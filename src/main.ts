import { allowedOriginsMiddleware } from './common/security/cors/allowed-origins.middleware';
// ✅ EN PREMIER : plus de threads pour les fichiers / DNS / gzip / images (avant toute autre opération)
import './common/perf/threadpool';
// ✅ Paramètres système : les valeurs de la base (system_settings) remplacent le .env AVANT le chargement des modules
import './system-settings/runtime-settings.preload';
import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bodyParser from 'body-parser';
import { Logger, ValidationPipe } from '@nestjs/common';
import * as dotenv from 'dotenv';
import * as express from 'express';
import { resolve } from 'path';
import { I18nService } from './libs/common/src';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { validationExceptionFactory } from './common/errors/validation-exception.factory';
import { SearchInputPipe } from './common/search/smart-search';
import { SafeClassSerializerInterceptor } from './common/interceptors/safe-class-serializer.interceptor';
import { ResponseMessageInterceptor } from './common/interceptors/response-message.interceptor';
import { MediaUrlInterceptor } from './common/interceptors/media-url.interceptor';
import {
  bodyParserErrorHandler,
  registerProcessErrorHandlers,
} from './common/errors/process-error-handlers';
import { recentRequestsTracker, startEventLoopMonitor } from './common/perf/event-loop-monitor';
import { configureSharp } from './common/perf/sharp-config';

dotenv.config();

// ✅ Erreurs hors requête (promesses oubliées...) : journalisées au lieu de tuer le serveur
registerProcessErrorHandlers();

// ✅ sharp : nombre de threads par image limité (sinon quelques uploads prennent tout le processeur)
configureSharp();

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const logger = new Logger('Bootstrap');

  const HOST = '0.0.0.0';
  const PORT = process.env.PORT ? parseInt(process.env.PORT) : 4000;

  const UPLOAD_PATH: string =
    process.env.NODE_ENV === 'production'
      ? (process.env.UPLOAD_PATH_PROD ?? '')
      : (process.env.UPLOAD_PATH_LOCAL ?? '');

  if (!UPLOAD_PATH) {
    throw new Error('UPLOAD_PATH not defined');
  }

  logger.log(`Upload Path: ${UPLOAD_PATH}`);

  const i18n = app.get(I18nService);

  // ✅ Diagnostic : « ⛔ Boucle bloquée X ms » dans pm2 logs quand le serveur gèle, avec les routes en cause
  app.use(recentRequestsTracker());

  // 🛡️ Sites web autorisés (CORS) gérés par l'application : CORS_ALLOWED_ORIGINS / CORS_MODE (29/12/2026)
  app.use(allowedOriginsMiddleware());
  startEventLoopMonitor();

  // CORS : géré par allowedOriginsMiddleware (ci-dessus), plus par Apache. Pas de app.enableCors().

  // ✅ Compression gzip des réponses JSON (listes 5 à 10 fois plus légères sur le réseau).
  //    Paquet « compression » (npm install) ; si absent, le serveur démarre sans compression.
  //    HTTP_COMPRESSION=false pour désactiver (ex. si Nginx compresse déjà).
  if (String(process.env.HTTP_COMPRESSION ?? 'true').toLowerCase() !== 'false') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const compression = require('compression');
      app.use(
        compression({
          threshold: 1024,
          // Pas de compression pour les flux temps réel ni les fichiers déjà compressés
          filter: (req: any, res: any) => {
            if (req.headers['x-no-compression']) return false;
            const type = String(res.getHeader('Content-Type') || '');
            if (/text\/event-stream|image\/|video\/|audio\/|application\/(zip|gzip|pdf|octet-stream)/i.test(type)) return false;
            return compression.filter(req, res);
          },
        }),
      );
      logger.log('Compression HTTP (gzip) activée');
    } catch {
      logger.warn('Paquet « compression » absent : lancez « npm install » pour activer la compression des réponses');
    }
  }

  // ✅ On conserve le corps BRUT (req.rawBody) pour vérifier les signatures de webhooks
  //    (ex. Cloudflare Stream). La vérification HMAC exige le corps exact, non re-sérialisé.
  app.use(
    bodyParser.json({
      limit: '10mb',
      verify: (req: any, _res, buf: Buffer) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
  // ✅ JSON invalide / corps trop volumineux → réponse JSON traduite
  app.use(bodyParserErrorHandler(i18n));

  app.useStaticAssets(resolve(__dirname, '..', 'uploads/users'), {
    prefix: '/uploads/users/',
  });
  // Conservé pour les anciennes versions des applications (liens …/uploads/...).
  // Les nouveaux liens passent par le domaine média (MEDIA_BASE_URL) servi par Apache.
  app.use('/uploads', express.static(UPLOAD_PATH));

  app.setGlobalPrefix('api/v1');

  // ✅ Validation : erreurs détaillées par champ, traduites par AllExceptionsFilter
  app.useGlobalPipes(
    // ✅ Recherche : « mol! » → « mol » sur toutes les routes (?search=, ?q=, ?keyword=…)
    new SearchInputPipe(),
    new ValidationPipe({
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  // ✅ Liens de fichiers : anciens « <api>/uploads/... » → MEDIA_BASE_URL (l'URL de l'API n'apparaît plus)
  app.useGlobalInterceptors(new MediaUrlInterceptor());

  // ✅ Sérialisation sécurisée : ne parcourt plus les objets HTTP natifs (res, socket, flux)
  //    → corrige le crash "this.removeListener is not a function" / ERR_INTERNAL_ASSERTION
  app.useGlobalInterceptors(new SafeClassSerializerInterceptor(app.get(Reflector)));

  // ✅ Messages de succès écrits en dur → traduits selon la langue (fr, en, es, sw, ar)
  app.useGlobalInterceptors(new ResponseMessageInterceptor());

  // ✅ Toutes les erreurs → réponse JSON homogène et traduite (fr, en, es, sw, ar)
  app.useGlobalFilters(new AllExceptionsFilter(i18n));

  // ✅ Arrêt propre (SIGTERM / SIGINT) : connexions BDD et sockets fermées correctement
  app.enableShutdownHooks();

  await app.listen(PORT, HOST);

  // ✅ Connexions keep-alive avec Apache / Nginx.
  //    Node ferme une connexion inactive après 5 s ; Apache la garde plus longtemps dans son pool et la réutilise
  //    → « 502 Proxy Error / connexion réinitialisée » par rafales quand il y a du trafic, puis tout revient.
  //    Node doit garder la connexion PLUS longtemps que le proxy.
  const server = app.getHttpServer();
  server.keepAliveTimeout = Number(process.env.HTTP_KEEP_ALIVE_MS) || 65000;
  server.headersTimeout = server.keepAliveTimeout + 5000;
  // Délai max d'une requête (uploads vidéo compris) : 0 = illimité (défaut Node 18+ : 300 s)
  server.requestTimeout = Number(process.env.HTTP_REQUEST_TIMEOUT_MS ?? 300000);
  logger.log(`Application démarrée sur http://localhost:${PORT}`);
}

bootstrap().catch((error) => {
  // Erreur au démarrage (BDD inaccessible, port occupé, variable manquante...)
  new Logger('Bootstrap').error(`Échec du démarrage : ${error?.message ?? error}`, error?.stack);
  process.exit(1);
});
