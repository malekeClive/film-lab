import type { ImageInfo } from '../image/inspect'
import { FilmLabError } from '../image/errors'
import type { Recipe } from '../recipes/recipe'
import { parseRecipe, sameRecipe } from '../recipes/schema'

export interface StoredPhoto {
  id: string
  name: string
  /** A copy of the imported file, byte for byte. For camera RAW, only its embedded JPEG. */
  file: Blob
  info: ImageInfo
  /** Small ungraded PNG, used for the photo list and the contact sheet. */
  thumbnail: Blob
  addedAt: number
}

const VERSION = 4
/** Databases older than this may still hold retired looks. */
const RETIRED_IN = 4

/** Whether a stored recipe still is exactly what was shipped. Unreadable data counts as changed. */
function isUntouched(stored: unknown, shipped: Recipe): boolean {
  try {
    return sameRecipe(parseRecipe(stored), shipped)
  } catch {
    return false
  }
}

const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Local storage for recipes and source photos, kept in separate stores. */
export class Database {
  private constructor(private readonly db: IDBDatabase) {}

  /**
   * `starters[n]` is written once, when a database moves past version n. So new
   * looks reach existing libraries, and deleted ones do not come back.
   * `retired` looks are removed once, unless the user changed them.
   */
  static async open(
    name: string,
    starters: readonly (readonly Recipe[])[],
    retired: readonly Recipe[] = [],
  ): Promise<Database> {
    const request = indexedDB.open(name, VERSION)
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) {
        request.result.createObjectStore('photos', { keyPath: 'id' })
        request.result.createObjectStore('recipes', { keyPath: 'id' })
      }
      const recipes = request.transaction!.objectStore('recipes')
      for (const recipe of oldVersion < RETIRED_IN ? retired : []) {
        const stored = recipes.get(recipe.id)
        stored.onsuccess = () => {
          if (isUntouched(stored.result, recipe)) recipes.delete(recipe.id)
        }
      }
      for (const recipe of starters.slice(oldVersion, VERSION).flat()) {
        // The user may have imported and edited this look already: keep theirs.
        const existing = recipes.getKey(recipe.id)
        existing.onsuccess = () => {
          if (existing.result === undefined) recipes.put(recipe)
        }
      }
    }
    const db = await settle(request)
    db.onversionchange = () => db.close() // let another tab upgrade
    return new Database(db)
  }

  /** Raw data: the caller validates it. */
  listRecipes = (): Promise<unknown[]> => settle(this.db.transaction('recipes').objectStore('recipes').getAll())
  putRecipe = (recipe: Recipe) => this.write('recipes', (store) => store.put(recipe))
  deleteRecipe = (id: string) => this.write('recipes', (store) => store.delete(id))

  async listPhotos(): Promise<StoredPhoto[]> {
    const photos: StoredPhoto[] = await settle(this.db.transaction('photos').objectStore('photos').getAll())
    return photos.sort((a, b) => a.addedAt - b.addedAt)
  }
  putPhoto = (photo: StoredPhoto) => this.write('photos', (store) => store.put(photo))
  deletePhoto = (id: string) => this.write('photos', (store) => store.delete(id))

  close(): void {
    this.db.close()
  }

  /** Resolves only once the data is committed. */
  private write(storeName: string, action: (store: IDBObjectStore) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(storeName, 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onerror = transaction.onabort = () =>
        reject(
          transaction.error?.name === 'QuotaExceededError'
            ? new FilmLabError('The browser has no storage space left. Remove some photos or free disk space.')
            : transaction.error,
        )
      action(transaction.objectStore(storeName))
    })
  }
}
