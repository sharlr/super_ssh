import "reflect-metadata";
import { randomBytes, createHmac, createHash, timingSafeEqual, scrypt as scryptCallback, createCipheriv, createDecipheriv } from "node:crypto";
import { promisify } from "node:util";
import { Body, CanActivate, Controller, Delete, ExecutionContext, Get, Injectable, Module, Param, Post, Put, Req, UnauthorizedException, BadRequestException, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { PrismaClient, MembershipRole, CredentialType, HostKeyStatus } from "@prisma/client";
import type { Request } from "express";
import { WebSocketGateway, SubscribeMessage, ConnectedSocket, MessageBody, OnGatewayDisconnect } from "@nestjs/websockets";
import { Client as SshClient, ClientChannel } from "ssh2";
import type { Socket } from "socket.io";

const scrypt = promisify(scryptCallback);
const prisma = new PrismaClient();
const signingSecret = process.env.SESSION_SIGNING_SECRET ?? "";
const vaultMasterKey = process.env.VAULT_MASTER_KEY ?? "";

function assertRuntimeSecrets() {
  if (Buffer.byteLength(signingSecret) < 32) throw new Error("SESSION_SIGNING_SECRET must contain at least 32 bytes");
  if (Buffer.from(vaultMasterKey, "base64").length !== 32) throw new Error("VAULT_MASTER_KEY must be a base64-encoded 32-byte key");
}
function issueToken(payload: { sub: string; org: string }) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 43200 })).toString("base64url");
  const signature = createHmac("sha256", signingSecret).update(body).digest("base64url");
  return body + "." + signature;
}
function verifyToken(token: string): { sub: string; org: string; exp: number } {
  const [body, signature] = token.split(".");
  if (!body || !signature) throw new UnauthorizedException();
  const expected = createHmac("sha256", signingSecret).update(body).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new UnauthorizedException();
  let payload: { sub: string; org: string; exp: number };
  try { payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { throw new UnauthorizedException(); }
  if (!payload.sub || !payload.org || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) throw new UnauthorizedException("Session expired");
  return payload;
}
function decryptSecret(identity: { ciphertext: string; nonce: string; authTag: string }) {
  const key = Buffer.from(vaultMasterKey, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(identity.nonce, "base64"));
  decipher.setAuthTag(Buffer.from(identity.authTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(identity.ciphertext, "base64")), decipher.final()]);
}
function encryptSecret(value: string) {
  const key = Buffer.from(vaultMasterKey, "base64");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), nonce: nonce.toString("base64"), authTag: cipher.getAuthTag().toString("base64"), keyVersion: 1 };
}
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64) as Buffer;
  return salt.toString("base64") + ":" + derived.toString("base64");
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltText, hashText] = stored.split(":");
  if (!saltText || !hashText) return false;
  const expected = Buffer.from(hashText, "base64");
  const actual = await scrypt(password, Buffer.from(saltText, "base64"), expected.length) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
type Principal = { userId: string; organizationId: string; role: MembershipRole };
type AuthedRequest = Request & { principal?: Principal };

@Injectable()
class AuthGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const authorization = req.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) throw new UnauthorizedException();
    const token = verifyToken(authorization.slice(7));
    const membership = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: token.sub, organizationId: token.org } } });
    if (!membership) throw new UnauthorizedException();
    req.principal = { userId: token.sub, organizationId: token.org, role: membership.role };
    return true;
  }
}

@Controller("auth")
class AuthController {
  @Post("register")
  async register(@Body() body: { email: string; name: string; password: string; organizationName: string }) {
    const email = String(body.email ?? "").trim().toLowerCase();
    const name = String(body.name ?? "").trim();
    const organizationName = String(body.organizationName ?? "").trim();
    const password = String(body.password ?? "");
    if (!email.includes("@") || !name || !organizationName || password.length < 12) throw new BadRequestException("Provide a valid email, name, organization and password of at least 12 characters");
    if (await prisma.user.findUnique({ where: { email } })) throw new BadRequestException("An account with this email already exists");
    const slug = organizationName.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + randomBytes(3).toString("hex");
    const user = await prisma.user.create({ data: { email, name, passwordHash: await hashPassword(password), memberships: { create: { role: MembershipRole.OWNER, organization: { create: { name: organizationName, slug } } } } } });
    const membership = await prisma.membership.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
    if (!membership) throw new Error("Organization membership creation failed");
    return { token: issueToken({ sub: user.id, org: membership.organizationId }), user: { id: user.id, email: user.email, name: user.name }, organization: { id: membership.organizationId, role: membership.role } };
  }
  @Post("login")
  async login(@Body() body: { email: string; password: string }) {
    const user = await prisma.user.findUnique({ where: { email: String(body.email ?? "").trim().toLowerCase() } });
    if (!user || !(await verifyPassword(String(body.password ?? ""), user.passwordHash))) throw new UnauthorizedException("Invalid email or password");
    const membership = await prisma.membership.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
    if (!membership) throw new UnauthorizedException("No organization membership");
    return { token: issueToken({ sub: user.id, org: membership.organizationId }), user: { id: user.id, email: user.email, name: user.name }, organization: { id: membership.organizationId, role: membership.role } };
  }
}

@Controller("hosts")
@UseGuards(AuthGuard)
class HostsController {
  @Get()
  list(@Req() req: AuthedRequest) {
    return prisma.host.findMany({ where: { organizationId: req.principal!.organizationId }, orderBy: [{ groupName: "asc" }, { name: "asc" }], select: { id: true, name: true, hostname: true, port: true, username: true, groupName: true, notes: true, identityId: true, createdAt: true, updatedAt: true } });
  }
  @Post()
  async create(@Req() req: AuthedRequest, @Body() body: any) {
    const name = String(body.name ?? "").trim(), hostname = String(body.hostname ?? "").trim(), username = String(body.username ?? "").trim();
    const port = Number(body.port ?? 22), groupName = String(body.groupName ?? "Ungrouped").trim() || "Ungrouped";
    if (!name || !hostname || !username || !Number.isInteger(port) || port < 1 || port > 65535) throw new BadRequestException("Name, hostname, username and a valid port are required");
    if (body.identityId) {
      const identity = await prisma.identity.findFirst({ where: { id: body.identityId, organizationId: req.principal!.organizationId } });
      if (!identity) throw new BadRequestException("Identity not found in this organization");
    }
    const host = await prisma.host.create({ data: { organizationId: req.principal!.organizationId, name, hostname, username, port, groupName, notes: body.notes ? String(body.notes) : null, identityId: body.identityId || null } });
    await prisma.auditEvent.create({ data: { organizationId: req.principal!.organizationId, actorUserId: req.principal!.userId, action: "HOST_CREATE", resourceType: "Host", resourceId: host.id } });
    return host;
  }
  @Put(":id")
  async update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: any) {
    const current = await prisma.host.findFirst({ where: { id, organizationId: req.principal!.organizationId } });
    if (!current) throw new BadRequestException("Host not found");
    const data: any = {};
    for (const key of ["name", "hostname", "username", "groupName", "notes"]) if (body[key] !== undefined) data[key] = body[key] === null ? null : String(body[key]).trim();
    if (body.port !== undefined) { const port = Number(body.port); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new BadRequestException("Invalid port"); data.port = port; }
    if (body.identityId !== undefined) {
      if (body.identityId) { const identity = await prisma.identity.findFirst({ where: { id: body.identityId, organizationId: req.principal!.organizationId } }); if (!identity) throw new BadRequestException("Identity not found"); }
      data.identityId = body.identityId || null;
    }
    return prisma.host.update({ where: { id }, data });
  }
  @Delete(":id")
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    const result = await prisma.host.deleteMany({ where: { id, organizationId: req.principal!.organizationId } });
    if (!result.count) throw new BadRequestException("Host not found");
    return { deleted: true };
  }
}

@Controller("identities")
@UseGuards(AuthGuard)
class IdentitiesController {
  @Get()
  list(@Req() req: AuthedRequest) {
    return prisma.identity.findMany({ where: { organizationId: req.principal!.organizationId }, select: { id: true, name: true, type: true, username: true, keyVersion: true, createdAt: true } });
  }
  @Post()
  async create(@Req() req: AuthedRequest, @Body() body: any) {
    const name = String(body.name ?? "").trim(), value = String(body.secret ?? "");
    const type = body.type === CredentialType.PRIVATE_KEY ? CredentialType.PRIVATE_KEY : CredentialType.PASSWORD;
    if (!name || !value) throw new BadRequestException("Identity name and secret are required");
    const encrypted = encryptSecret(value);
    const identity = await prisma.identity.create({ data: { organizationId: req.principal!.organizationId, name, type, username: body.username ? String(body.username) : null, ...encrypted } });
    await prisma.auditEvent.create({ data: { organizationId: req.principal!.organizationId, actorUserId: req.principal!.userId, action: "IDENTITY_CREATE", resourceType: "Identity", resourceId: identity.id } });
    return { id: identity.id, name: identity.name, type: identity.type, username: identity.username, createdAt: identity.createdAt };
  }
  @Delete(":id")
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    const used = await prisma.host.count({ where: { identityId: id, organizationId: req.principal!.organizationId } });
    if (used) throw new BadRequestException("Identity is assigned to a host; remove the assignment first");
    const result = await prisma.identity.deleteMany({ where: { id, organizationId: req.principal!.organizationId } });
    if (!result.count) throw new BadRequestException("Identity not found");
    return { deleted: true };
  }
}
@Controller("audit")
@UseGuards(AuthGuard)
class AuditController {
  @Get()
  list(@Req() req: AuthedRequest) {
    return prisma.auditEvent.findMany({ where: { organizationId: req.principal!.organizationId }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, actorUserId: true, action: true, resourceType: true, resourceId: true, outcome: true, createdAt: true } });
  }
}
@Controller()
class HealthController { @Get("health") health() { return { status: "ok", service: "ssh-cloud-api" }; } }
@Module({ controllers: [HealthController, AuthController, HostsController, HostKeysController, IdentitiesController, AuditController], providers: [AuthGuard, TerminalGateway] })
class AppModule {}
async function bootstrap() {
  assertRuntimeSecrets();
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: (process.env.WEB_ORIGIN ?? "http://localhost:3000").split(","), credentials: false });
  app.setGlobalPrefix("api");
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, "0.0.0.0");
  console.log(`SSH Cloud API listening on port ${port}`);
}
void bootstrap();
