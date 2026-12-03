import "reflect-metadata";
import { Controller, Get, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Controller()
class HealthController {
  @Get("/health")
  health() {
    return { status: "ok", service: "ssh-cloud-api", stage: "foundation" };
  }

  @Get("/api/v1")
  info() {
    return { name: "SSH Cloud Manager API", version: "0.1.0", status: "foundation" };
  }
}

@Module({ controllers: [HealthController] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:3000", credentials: true });
  app.setGlobalPrefix("api");
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, "0.0.0.0");
  console.log(`SSH Cloud API listening on port ${port}`);
}

void bootstrap();
