import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { join } from 'path';
import { AppModule } from './app.module';
import { ensureSchemas } from './common/ensure-schemas';
import { setUpKhata } from './khata/http';

async function bootstrap() {
  await ensureSchemas(
    process.env.DATABASE_URL ?? '',
    process.env.DATABASE_SSL === 'true',
  );
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.setGlobalPrefix('api');
  // Interim local storage for ticket documents; move to Cloudflare R2 before production.
  app.useStaticAssets(join(__dirname, '..', 'uploads'), { prefix: '/uploads' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean),
    exposedHeaders: ['Content-Disposition'], // the name of a file that Khata's website saves
  });
  setUpKhata(app);

  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('AskUs API').setVersion('0.1.0').addBearerAuth().build(),
  );
  SwaggerModule.setup('docs', app, doc);

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  // Node cuts off a request that takes over 5 minutes to arrive, which a few hundred MB on a slow line does.
  app.getHttpServer().requestTimeout = 15 * 60_000;
  Logger.log(`AskUs API listening on :${port} (docs at /docs)`, 'Bootstrap');
}

bootstrap();
