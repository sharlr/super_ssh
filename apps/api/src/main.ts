import "dotenv/config";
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
  @Get("export")
  async export(@Req() req: AuthedRequest) {
    const from = (req.query as any).from ? new Date(String((req.query as any).from) + "T00:00:00.000Z") : new Date(0);
    const to = (req.query as any).to ? new Date(String((req.query as any).to) + "T23:59:59.999Z") : new Date();
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) throw new BadRequestException("Invalid history date range");
    const items = await prisma.auditEvent.findMany({ where: { organizationId: req.principal!.organizationId, createdAt: { gte: from, lte: to } }, orderBy: { createdAt: "desc" }, select: { id: true, actorUserId: true, action: true, resourceType: true, resourceId: true, outcome: true, ipAddress: true, metadata: true, createdAt: true } });
    return { from: from.toISOString(), to: to.toISOString(), items };
  }
  @Get()
  async list(@Req() req: AuthedRequest) {
    const page = Math.max(1, Number((req.query as any).page) || 1);
    const pageSize = 20;
    const where = { organizationId: req.principal!.organizationId };
    const [items, total] = await Promise.all([
      prisma.auditEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, actorUserId: true, action: true, resourceType: true, resourceId: true, outcome: true, ipAddress: true, metadata: true, createdAt: true } }),
      prisma.auditEvent.count({ where })
    ]);
    return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }
}

@Controller("snippets")
@UseGuards(AuthGuard)
class SnippetsController {
  @Get()
  list(@Req() req: AuthedRequest) {
    return prisma.snippet.findMany({ where: { organizationId: req.principal!.organizationId }, orderBy: [{ category: "asc" }, { title: "asc" }] });
  }
  @Post()
  async create(@Req() req: AuthedRequest, @Body() body: any) {
    const title = String(body.title ?? "").trim();
    const command = String(body.command ?? "").trim();
    if (!title || !command) throw new BadRequestException("Snippet title and command are required");
    const snippet = await prisma.snippet.create({ data: { organizationId: req.principal!.organizationId, title, command, description: String(body.description ?? "").trim(), category: String(body.category ?? "General").trim() || "General" } });
    await prisma.auditEvent.create({ data: { organizationId: req.principal!.organizationId, actorUserId: req.principal!.userId, action: "SNIPPET_CREATE", resourceType: "Snippet", resourceId: snippet.id } });
    return snippet;
  }
  @Put(":id")
  async update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: any) {
    const current = await prisma.snippet.findFirst({ where: { id, organizationId: req.principal!.organizationId } });
    if (!current) throw new BadRequestException("Snippet not found");
    const data: any = {};
    for (const key of ["title", "description", "category", "command"]) if (body[key] !== undefined) data[key] = String(body[key]).trim();
    if (data.title !== undefined && !data.title) throw new BadRequestException("Snippet title is required");
    if (data.command !== undefined && !data.command) throw new BadRequestException("Snippet command is required");
    const snippet = await prisma.snippet.update({ where: { id }, data });
    await prisma.auditEvent.create({ data: { organizationId: req.principal!.organizationId, actorUserId: req.principal!.userId, action: "SNIPPET_UPDATE", resourceType: "Snippet", resourceId: id } });
    return snippet;
  }
  @Delete(":id")
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    const result = await prisma.snippet.deleteMany({ where: { id, organizationId: req.principal!.organizationId } });
    if (!result.count) throw new BadRequestException("Snippet not found");
    await prisma.auditEvent.create({ data: { organizationId: req.principal!.organizationId, actorUserId: req.principal!.userId, action: "SNIPPET_DELETE", resourceType: "Snippet", resourceId: id } });
    return { deleted: true };
  }
}

@Controller("hosts")
@UseGuards(AuthGuard)
class HostKeysController {
  @Get(":id/host-keys")
  async list(@Req() req: AuthedRequest, @Param("id") id: string) {
    const host = await prisma.host.findFirst({ where: { id, organizationId: req.principal!.organizationId } });
    if (!host) throw new BadRequestException("Host not found");
    return prisma.knownHostKey.findMany({ where: { hostId: id }, select: { id: true, algorithm: true, fingerprint: true, status: true, createdAt: true } });
  }
  @Post(":id/host-keys/:keyId/trust")
  async trust(@Req() req: AuthedRequest, @Param("id") id: string, @Param("keyId") keyId: string) {
    const key = await prisma.knownHostKey.findFirst({ where: { id: keyId, hostId: id, host: { organizationId: req.principal!.organizationId } } });
    if (!key) throw new BadRequestException("Pending host key not found");
    await prisma.knownHostKey.update({ where: { id: keyId }, data: { status: HostKeyStatus.TRUSTED } });
    await prisma.auditEvent.create({ data: { organizationId: req.principal!.organizationId, actorUserId: req.principal!.userId, action: "HOST_KEY_TRUST", resourceType: "KnownHostKey", resourceId: keyId } });
    return { trusted: true, fingerprint: key.fingerprint };
  }
  @Post(":id/host-keys/:keyId/reject")
  async reject(@Req() req: AuthedRequest, @Param("id") id: string, @Param("keyId") keyId: string) {
    const key = await prisma.knownHostKey.findFirst({ where: { id: keyId, hostId: id, host: { organizationId: req.principal!.organizationId } } });
    if (!key) throw new BadRequestException("Host key not found");
    await prisma.knownHostKey.update({ where: { id: keyId }, data: { status: HostKeyStatus.REJECTED } });
    return { rejected: true };
  }
}

type ActiveTerminal = { ssh: SshClient; stream?: ClientChannel };
@WebSocketGateway({ namespace: "/terminal", cors: { origin: (process.env.WEB_ORIGIN ?? "http://localhost:3000").split(",") } })
class TerminalGateway implements OnGatewayDisconnect {
  private sessions = new Map<string, ActiveTerminal>();
  async handleConnection(socket: Socket) {
    try {
      const payload = verifyToken(String(socket.handshake.auth?.token ?? ""));
      const membership = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: payload.sub, organizationId: payload.org } } });
      if (!membership) throw new UnauthorizedException();
      socket.data.principal = { userId: payload.sub, organizationId: payload.org, role: membership.role } as Principal;
      socket.emit("terminal:authenticated");
    } catch {
      socket.emit("terminal:error", { message: "Authentication required" });
      socket.disconnect(true);
    }
  }
  @SubscribeMessage("terminal:start")
  async start(@ConnectedSocket() socket: Socket, @MessageBody() payload: { hostId: string }) {
    const principal = socket.data.principal as Principal | undefined;
    if (!principal) { socket.emit("terminal:error", { message: "Not authenticated" }); return; }
    if (!payload?.hostId) { socket.emit("terminal:error", { message: "Host is required" }); return; }
    this.stop(socket.id);
    const host = await prisma.host.findFirst({ where: { id: payload.hostId, organizationId: principal.organizationId }, include: { identity: true } });
    if (!host) { socket.emit("terminal:error", { message: "Host not found" }); return; }
    if (!host.identity) { socket.emit("terminal:error", { message: "Assign an encrypted credential identity to this host first" }); return; }
    const secret = decryptSecret(host.identity);
    const ssh = new SshClient();
    this.sessions.set(socket.id, { ssh });
    ssh.on("ready", () => {
      ssh.shell({ term: "xterm-256color", cols: 120, rows: 32 }, (error, stream) => {
        if (error) { socket.emit("terminal:error", { message: error.message }); this.stop(socket.id); return; }
        const active = this.sessions.get(socket.id);
        if (!active) { stream.close(); return; }
        active.stream = stream;
        socket.emit("terminal:ready", { host: host.name });
        stream.on("data", (chunk: Buffer) => socket.emit("terminal:data", chunk.toString("utf8")));
        stream.on("close", () => { socket.emit("terminal:closed"); this.stop(socket.id); });
        stream.stderr.on("data", (chunk: Buffer) => socket.emit("terminal:data", chunk.toString("utf8")));
      });
    });
    ssh.on("error", (error: Error) => { socket.emit("terminal:error", { message: error.message }); this.stop(socket.id); });
    ssh.on("close", () => this.stop(socket.id));
    const hostVerifier = (key: Buffer, callback: (verified: boolean) => void) => {
      void (async () => {
        const fingerprint = createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
        const existing = await prisma.knownHostKey.findUnique({ where: { hostId_fingerprint: { hostId: host.id, fingerprint } } });
        if (existing?.status === HostKeyStatus.TRUSTED) { callback(true); return; }
        const pending = existing ?? await prisma.knownHostKey.create({ data: { hostId: host.id, algorithm: "ssh-host-key", fingerprint, publicKey: key.toString("base64"), status: HostKeyStatus.PENDING } });
        socket.emit("terminal:host-key-required", { hostId: host.id, keyId: pending.id, fingerprint: "SHA256:" + fingerprint, algorithm: pending.algorithm });
        callback(false);
      })().catch((error: Error) => { socket.emit("terminal:error", { message: "Host key verification failed: " + error.message }); callback(false); });
    };
    const config: any = { host: host.hostname, port: host.port, username: host.username, readyTimeout: 15000, keepaliveInterval: 10000, hostVerifier };
    if (host.identity.type === CredentialType.PRIVATE_KEY) config.privateKey = secret;
    else config.password = secret.toString("utf8");
    ssh.connect(config);
    await prisma.auditEvent.create({ data: { organizationId: principal.organizationId, actorUserId: principal.userId, action: "SSH_CONNECT_ATTEMPT", resourceType: "Host", resourceId: host.id } });
  }
  @SubscribeMessage("terminal:input")
  input(@ConnectedSocket() socket: Socket, @MessageBody() payload: { data: string }) { this.sessions.get(socket.id)?.stream?.write(String(payload?.data ?? "")); }
  @SubscribeMessage("terminal:resize")
  resize(@ConnectedSocket() socket: Socket, @MessageBody() payload: { cols: number; rows: number }) {
    const cols = Math.max(20, Math.min(500, Number(payload?.cols) || 120));
    const rows = Math.max(5, Math.min(200, Number(payload?.rows) || 32));
    this.sessions.get(socket.id)?.stream?.setWindow(rows, cols, 0, 0);
  }
  @SubscribeMessage("terminal:stop")
  stopRequest(@ConnectedSocket() socket: Socket) { this.stop(socket.id); }
  handleDisconnect(socket: Socket) { this.stop(socket.id); }
  private stop(id: string) {
    const active = this.sessions.get(id);
    if (!active) return;
    this.sessions.delete(id);
    try { active.stream?.close(); } catch { /* already closed */ }
    try { active.ssh.end(); } catch { /* already closed */ }
  }
}

@Controller()
class HealthController { @Get("health") health() { return { status: "ok", service: "ssh-cloud-api" }; } }

@Controller("backup")
@UseGuards(AuthGuard)
class BackupController {
  @Get("export")
  async export(@Req() req: AuthedRequest) {
    const organizationId = req.principal!.organizationId;
    const [hosts, identities, snippets] = await Promise.all([
      prisma.host.findMany({ where: { organizationId }, select: { name: true, hostname: true, port: true, username: true, groupName: true, notes: true, identityId: true } }),
      prisma.identity.findMany({ where: { organizationId }, select: { id: true, name: true, type: true, username: true, ciphertext: true, nonce: true, authTag: true, keyVersion: true } }),
      prisma.snippet.findMany({ where: { organizationId }, select: { title: true, description: true, category: true, command: true } })
    ]);
    return { format: "ssh-cloud-manager-backup", version: 1, exportedAt: new Date().toISOString(), credentialsEncryption: "AES-256-GCM; requires the same VAULT_MASTER_KEY to restore", hosts, identities, snippets };
  }
  @Post("import")
  async import(@Req() req: AuthedRequest, @Body() body: any) {
    if (body?.format !== "ssh-cloud-manager-backup" || body?.version !== 1) throw new BadRequestException("Unsupported backup file");
    const organizationId = req.principal!.organizationId;
    const identityMap = new Map<string, string>();
    for (const i of Array.isArray(body.identities) ? body.identities : []) {
      if (!i.name || !i.ciphertext || !i.nonce || !i.authTag || !i.type) continue;
      try { decryptSecret({ ciphertext: String(i.ciphertext), nonce: String(i.nonce), authTag: String(i.authTag) }); } catch { throw new BadRequestException("Credentials in this backup cannot be decrypted with this server VAULT_MASTER_KEY. Restore using the original vault key."); }
      const created = await prisma.identity.create({ data: { organizationId, name: String(i.name), type: i.type === "PRIVATE_KEY" ? CredentialType.PRIVATE_KEY : CredentialType.PASSWORD, username: i.username ? String(i.username) : null, ciphertext: String(i.ciphertext), nonce: String(i.nonce), authTag: String(i.authTag), keyVersion: Number(i.keyVersion) || 1 } });
      identityMap.set(String(i.id), created.id);
    }
    for (const h of Array.isArray(body.hosts) ? body.hosts : []) {
      const port = Number(h.port ?? 22);
      if (!h.name || !h.hostname || !h.username || !Number.isInteger(port) || port < 1 || port > 65535) continue;
      await prisma.host.create({ data: { organizationId, name: String(h.name), hostname: String(h.hostname), username: String(h.username), port, groupName: String(h.groupName ?? "Ungrouped"), notes: h.notes ? String(h.notes) : null, identityId: h.identityId ? identityMap.get(String(h.identityId)) ?? null : null } });
    }
    for (const s of Array.isArray(body.snippets) ? body.snippets : []) {
      if (!s.title || !s.command) continue;
      await prisma.snippet.create({ data: { organizationId, title: String(s.title), description: String(s.description ?? ""), category: String(s.category ?? "General"), command: String(s.command) } });
    }
    await prisma.auditEvent.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "BACKUP_IMPORT", resourceType: "Backup", outcome: "SUCCESS" } });
    return { imported: { hosts: Array.isArray(body.hosts) ? body.hosts.length : 0, identities: identityMap.size, snippets: Array.isArray(body.snippets) ? body.snippets.length : 0 } };
  }
}

@Module({ controllers: [HealthController, AuthController, HostsController, HostKeysController, IdentitiesController, AuditController, SnippetsController, BackupController], providers: [AuthGuard, TerminalGateway] })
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
