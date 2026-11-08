/** Named project adoption through the official workspace commands. */
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'

export interface ProjectActions {
  create(path: string): Promise<{ created: boolean; workspace: { workspaceId: WorkspaceId; title: string } }>
  rename(id: WorkspaceId, title: string): Promise<unknown>
  discard(id: WorkspaceId): Promise<void>
}

export class ExistingProjectError extends Error {
  constructor(readonly title: string) { super('This folder already belongs to a project') }
}

/** Never rename an existing registration, and undo only the empty registration this call created. */
export async function createNamedProject(actions: ProjectActions, path: string, title: string): Promise<void> {
  const name = title.trim()
  if (!path || !name) throw new Error('A project name and source folder are required')
  const result = await actions.create(path)
  if (!result.created) throw new ExistingProjectError(result.workspace.title)
  try {
    if (result.workspace.title !== name) await actions.rename(result.workspace.workspaceId, name)
  } catch (error) {
    try { await actions.discard(result.workspace.workspaceId) }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Could not save the name or undo the project registration') }
    throw error
  }
}

