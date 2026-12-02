import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  // Design §2: every route lives under /api/v1.
  app.setGlobalPrefix('api/v1');
  const port = Number(process.env.API_PORT ?? 3000);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`NEXORA api listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
