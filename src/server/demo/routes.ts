// Instancia única de los handlers de la demo para las rutas de Next.
import "server-only";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { createEntityService } from "../entities/service";
import { getEnv } from "../env";
import { createManuscriptService } from "../manuscript/service";
import { createDemoHandlers, type DemoHandlers } from "./http";
import { seedDemo } from "./seed";
import { createDemoService } from "./service";

let handlers: DemoHandlers | undefined;

export function demoHandlers(): DemoHandlers {
  if (!handlers) {
    const env = getEnv();
    const services = {
      manuscript: createManuscriptService({ sql: getSql() }),
      entities: createEntityService({ sql: getSql() }),
    };
    handlers = createDemoHandlers(
      createDemoService({ auth: authService(), seed: (userId, locale) => seedDemo(services, userId, locale) }),
      { secureCookies: env.secureCookies, trustProxyHeaders: env.trustProxyHeaders },
    );
  }
  return handlers;
}
