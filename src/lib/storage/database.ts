import type { ImageInfo } from '../image/inspect'
import { FilmLabError } from '../image/errors'
import type { Recipe } from '../recipes/recipe'

export interface StoredPhoto {
  id: string
  name: string
  /** A copy of the imported file, byte for byte. */
  file: Blob
  info: ImageInfo
  /** Small ungraded PNG, used for the photo list and the contact sheet. */
  thumbnail: Blob
  addedAt: number
}

const VERSION = 1

const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Local storage for recipes and source photos, kept in separate stores. */
export class Database {
  private constructor(private readonly db: IDBDatabase) {}

  /** `starters` are written once, when the database is first created. */
  static async open(name: string, starters: readonly Recipe[]): Promise<Database> {
    const request = indexedDB.open(name, VERSION)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('photos', { keyPath: 'id' })
      const recipes = request.result.createObjectStore('recipes', { keyPath: 'id' })
      for (const recipe of starters) recipes.put(recipe)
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
