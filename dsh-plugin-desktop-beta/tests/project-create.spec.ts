import { expect, it, vi } from 'vitest'
import { createNamedProject, ExistingProjectError, type ProjectActions } from '../src/client/project-create-actions.ts'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'

const id = 'project-fixture' as WorkspaceId
function actions(): ProjectActions {
  return { create: vi.fn(async () => ({ created: true, workspace: { workspaceId: id, title: 'folder' } })), rename: vi.fn(async () => {}), discard: vi.fn(async () => {}) }
}

it('saves the chosen project name after adopting the source folder', async () => {
  const api = actions()
  await createNamedProject(api, '/fixture/folder', '  我的项目  ')
  expect(api.create).toHaveBeenCalledExactlyOnceWith('/fixture/folder')
  expect(api.rename).toHaveBeenCalledExactlyOnceWith(id, '我的项目')
  expect(api.discard).not.toHaveBeenCalled()
})

it('never renames or discards a project that already owns the chosen folder', async () => {
  const api = actions()
  vi.mocked(api.create).mockResolvedValue({ created: false, workspace: { workspaceId: id, title: '已有项目' } })
  await expect(createNamedProject(api, '/fixture/folder', '覆盖名称')).rejects.toBeInstanceOf(ExistingProjectError)
  expect(api.rename).not.toHaveBeenCalled()
  expect(api.discard).not.toHaveBeenCalled()
})

it('undoes only this attempt\'s registration when saving its title fails', async () => {
  const api = actions()
  vi.mocked(api.rename).mockRejectedValue(new Error('name conflict'))
  await expect(createNamedProject(api, '/fixture/folder', '新名称')).rejects.toThrow('name conflict')
  expect(api.discard).toHaveBeenCalledExactlyOnceWith(id)
})

it('reports cleanup failure and validates input before registering a project', async () => {
  const api = actions()
  await expect(createNamedProject(api, '/fixture/folder', ' ')).rejects.toThrow('required')
  expect(api.create).not.toHaveBeenCalled()
  vi.mocked(api.rename).mockRejectedValue(new Error('rename failed'))
  vi.mocked(api.discard).mockRejectedValue(new Error('offline'))
  await expect(createNamedProject(api, '/fixture/folder', '新名称')).rejects.toBeInstanceOf(AggregateError)
})
