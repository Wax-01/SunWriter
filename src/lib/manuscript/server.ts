// Servicio del manuscrito para las páginas de servidor (las llamadas del navegador van por la API).
import "server-only";
import { getSql } from "@/server/db/client";
import { createManuscriptService, type ManuscriptService } from "@/server/manuscript/service";

let service: ManuscriptService | undefined;

export function manuscriptService(): ManuscriptService {
  service ??= createManuscriptService({ sql: getSql() });
  return service;
}
