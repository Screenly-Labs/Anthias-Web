// Thin filesystem seam over OPFS.
//
// Everything the app persists goes through this interface, for two
// reasons: the atomic-write dance in document.ts can then be tested
// against an in-memory fake that simulates losing power mid-write, and
// the OPFS quirks (no paths, only nested handles) stay in one file.

export interface Vfs {
  readText(path: string): Promise<string | null>
  writeText(path: string, text: string): Promise<void>
  readFile(path: string): Promise<File | null>
  writeFile(path: string, data: Blob): Promise<void>
  appendText(path: string, text: string): Promise<void>
  move(from: string, to: string): Promise<void>
  remove(path: string): Promise<void>
  exists(path: string): Promise<boolean>
  list(dir: string): Promise<string[]>
}

// FileSystemFileHandle.move() ships in Chromium but isn't in the DOM
// lib yet. Chromium-only is a stated scope decision, so declare it
// rather than feature-detect around it.
type MovableFileHandle = FileSystemFileHandle & {
  move(parent: FileSystemDirectoryHandle, name: string): Promise<void>
}

function splitPath(path: string): { dirs: string[]; name: string } {
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop()
  if (!name) throw new Error(`Not a file path: ${path}`)
  return { dirs: parts, name }
}

export class OpfsVfs implements Vfs {
  #rootPromise: Promise<FileSystemDirectoryHandle> | null = null

  #root(): Promise<FileSystemDirectoryHandle> {
    this.#rootPromise ??= navigator.storage.getDirectory()
    return this.#rootPromise
  }

  async #dir(
    dirs: string[],
    create: boolean,
  ): Promise<FileSystemDirectoryHandle | null> {
    let handle = await this.#root()
    for (const part of dirs) {
      try {
        handle = await handle.getDirectoryHandle(part, { create })
      } catch (err) {
        if (!create && isNotFound(err)) return null
        throw err
      }
    }
    return handle
  }

  async #file(
    path: string,
    create: boolean,
  ): Promise<FileSystemFileHandle | null> {
    const { dirs, name } = splitPath(path)
    const dir = await this.#dir(dirs, create)
    if (!dir) return null
    try {
      return await dir.getFileHandle(name, { create })
    } catch (err) {
      if (!create && isNotFound(err)) return null
      throw err
    }
  }

  async readText(path: string): Promise<string | null> {
    const file = await this.readFile(path)
    return file ? await file.text() : null
  }

  async writeText(path: string, text: string): Promise<void> {
    await this.writeFile(path, new Blob([text], { type: 'application/json' }))
  }

  /** Appends without rewriting what is already there. Writing the whole
   * file back on every change is fine for a document of a few hundred
   * kilobytes; for a log that grows all day it is the difference
   * between a few bytes and megabytes of flash traffic per write. */
  async appendText(path: string, text: string): Promise<void> {
    const handle = await this.#file(path, true)
    if (!handle) throw new Error(`Cannot create ${path}`)

    const size = (await handle.getFile()).size
    const writable = await handle.createWritable({ keepExistingData: true })
    try {
      await writable.write({ type: 'write', position: size, data: text })
    } catch (err) {
      await writable.abort().catch(() => {})
      throw err
    }
    await writable.close()
  }

  async readFile(path: string): Promise<File | null> {
    const handle = await this.#file(path, false)
    if (!handle) return null
    try {
      return await handle.getFile()
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
  }

  async writeFile(path: string, data: Blob): Promise<void> {
    const handle = await this.#file(path, true)
    if (!handle) throw new Error(`Cannot create ${path}`)
    // createWritable() buffers into a swap file and only commits on
    // close(), so a crash before close leaves the previous contents.
    const writable = await handle.createWritable()
    try {
      await writable.write(data)
    } catch (err) {
      await writable.abort().catch(() => {})
      throw err
    }
    await writable.close()
  }

  async move(from: string, to: string): Promise<void> {
    const handle = (await this.#file(from, false)) as MovableFileHandle | null
    if (!handle) throw new Error(`Cannot move missing file ${from}`)
    const { dirs, name } = splitPath(to)
    const dir = await this.#dir(dirs, true)
    if (!dir) throw new Error(`Cannot create directory for ${to}`)
    await handle.move(dir, name)
  }

  async remove(path: string): Promise<void> {
    const { dirs, name } = splitPath(path)
    const dir = await this.#dir(dirs, false)
    if (!dir) return
    try {
      await dir.removeEntry(name)
    } catch (err) {
      if (!isNotFound(err)) throw err
    }
  }

  async exists(path: string): Promise<boolean> {
    return (await this.#file(path, false)) !== null
  }

  async list(dir: string): Promise<string[]> {
    const handle = await this.#dir(dir.split('/').filter(Boolean), false)
    if (!handle) return []
    const names: string[] = []
    for await (const name of handle.keys()) names.push(name)
    return names
  }
}

function isNotFound(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'NotFoundError'
}
