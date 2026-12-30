// Atajos para las pruebas de integración de otros módulos: una ficha en el primer grupo del libro o de la saga.
import { createEntitySchema } from "./schemas";
import type { EntityService } from "./service";

export async function addProjectEntity(service: EntityService, userId: string, projectId: string, name: string) {
  const [group] = await service.listProjectGroups(userId, projectId);
  return service.createProjectEntity(userId, projectId, createEntitySchema.parse({ name, groupId: group.id }));
}

export async function addSeriesEntity(service: EntityService, userId: string, seriesId: string, name: string) {
  const [group] = await service.listSeriesGroups(userId, seriesId);
  return service.createSeriesEntity(userId, seriesId, createEntitySchema.parse({ name, groupId: group.id }));
}
