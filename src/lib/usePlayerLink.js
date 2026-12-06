import { useEffect, useState } from 'react'
import { href } from './router.js'
import { loadPlayerIndex, findPlayerId } from './playerDatabase.js'

/**
 * Link a player named by ESPN to his page in the database, once the index
 * has loaded; plain text until then, or if he isn't in it.
 */
export function usePlayerLink() {
  const [index, setIndex] = useState(null)
  useEffect(() => { loadPlayerIndex().then(setIndex).catch(() => {}) }, [])
  return (name, team) => {
    const id = findPlayerId(index, name, team)
    return id ? href(`player/${id}`) : null
  }
}
