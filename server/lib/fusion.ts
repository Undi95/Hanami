// Fusion — le jeu de tuiles des activités (server/lib/activities.ts). Les règles
// sont celles, libres, du genre : sur une grille de 4 × 4, on fait glisser
// toutes les tuiles dans une direction ; deux tuiles égales qui se rencontrent
// fusionnent en une seule (leur somme, ajoutée au score), une seule fois par
// coup ; après chaque coup qui a bougé quelque chose, une tuile apparaît (un 2,
// ou un 4 une fois sur dix) sur une case vide. La partie s'arrête quand plus
// aucun coup ne bouge rien.
//
// Pur et déterministe à hasard donné (rng injecté) : le jeu se teste sans hasard.

export type Direction = 'up' | 'down' | 'left' | 'right'
export const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right']
export const SIZE = 4

export interface FusionGame {
  /** SIZE × SIZE cases, ligne par ligne ; 0 = vide. */
  cells: number[]
  score: number
  moves: number
  /** Plus aucun coup ne bouge rien. */
  over: boolean
}

/** Un nombre au hasard dans [0, 1). */
export type Rng = () => number

function emptyCells(cells: number[]): number[] {
  const out: number[] = []
  cells.forEach((v, i) => {
    if (v === 0) out.push(i)
  })
  return out
}

/** Une tuile neuve (2, ou 4 une fois sur dix) sur une case vide tirée au hasard. */
function spawn(cells: number[], rng: Rng): number[] {
  const empty = emptyCells(cells)
  if (empty.length === 0) return cells
  const next = [...cells]
  next[empty[Math.min(empty.length - 1, Math.floor(rng() * empty.length))]] = rng() < 0.1 ? 4 : 2
  return next
}

export function newGame(rng: Rng): FusionGame {
  return { cells: spawn(spawn(Array<number>(SIZE * SIZE).fill(0), rng), rng), score: 0, moves: 0, over: false }
}

/**
 * Fait glisser une ligne vers son début : les tuiles se serrent, deux égales qui
 * se suivent fusionnent (une fois par coup : 2 2 2 2 donne 4 4, pas 8).
 */
export function slideLine(line: number[]): { line: number[]; gained: number } {
  const values = line.filter((v) => v !== 0)
  const out: number[] = []
  let gained = 0
  for (let i = 0; i < values.length; i++) {
    if (i + 1 < values.length && values[i] === values[i + 1]) {
      out.push(values[i] * 2)
      gained += values[i] * 2
      i++
    } else out.push(values[i])
  }
  while (out.length < line.length) out.push(0)
  return { line: out, gained }
}

/** Les cases de la k-ième ligne, dans l'ordre où les tuiles glissent (du bord vers lequel elles vont). */
function lineIndices(direction: Direction, k: number): number[] {
  const idx: number[] = []
  for (let j = 0; j < SIZE; j++) {
    if (direction === 'left') idx.push(k * SIZE + j)
    else if (direction === 'right') idx.push(k * SIZE + (SIZE - 1 - j))
    else if (direction === 'up') idx.push(j * SIZE + k)
    else idx.push((SIZE - 1 - j) * SIZE + k)
  }
  return idx
}

/** Les cases après avoir glissé dans une direction, sans tuile neuve. */
function slide(cells: number[], direction: Direction): { cells: number[]; gained: number; moved: boolean } {
  const next = [...cells]
  let gained = 0
  let moved = false
  for (let k = 0; k < SIZE; k++) {
    const idx = lineIndices(direction, k)
    const r = slideLine(idx.map((i) => cells[i]))
    r.line.forEach((v, j) => {
      if (next[idx[j]] !== v) moved = true
      next[idx[j]] = v
    })
    gained += r.gained
  }
  return { cells: next, gained, moved }
}

/** Reste-t-il un coup qui bouge quelque chose ? */
export function canMove(cells: number[]): boolean {
  if (cells.includes(0)) return true
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = cells[r * SIZE + c]
      if (c + 1 < SIZE && v === cells[r * SIZE + c + 1]) return true
      if (r + 1 < SIZE && v === cells[(r + 1) * SIZE + c]) return true
    }
  }
  return false
}

/** Les directions qui bougeraient quelque chose. */
export function legalMoves(game: FusionGame): Direction[] {
  return game.over ? [] : DIRECTIONS.filter((d) => slide(game.cells, d).moved)
}

/** Un coup. Un coup qui ne bouge rien ne compte pas (moved: false, partie inchangée). */
export function move(game: FusionGame, direction: Direction, rng: Rng): { game: FusionGame; moved: boolean; gained: number } {
  if (game.over) return { game, moved: false, gained: 0 }
  const s = slide(game.cells, direction)
  if (!s.moved) return { game, moved: false, gained: 0 }
  const cells = spawn(s.cells, rng)
  return { game: { cells, score: game.score + s.gained, moves: game.moves + 1, over: !canMove(cells) }, moved: true, gained: s.gained }
}

export function bestTile(game: FusionGame): number {
  return Math.max(0, ...game.cells)
}

/** Le plateau en texte, pour le modèle : une rangée par ligne, « . » pour une case vide. */
export function boardText(game: FusionGame): string {
  const width = Math.max(1, ...game.cells.map((v) => String(v).length))
  const rows: string[] = []
  for (let r = 0; r < SIZE; r++) {
    rows.push(
      game.cells
        .slice(r * SIZE, r * SIZE + SIZE)
        .map((v) => (v === 0 ? '.' : String(v)).padStart(width))
        .join(' '),
    )
  }
  return rows.join('\n')
}

const isPowerOfTwo = (v: number): boolean => Number.isInteger(v) && v >= 2 && (v & (v - 1)) === 0

/** Une partie relue sur le disque (fichier retouché à la main) : valide, ou null. */
export function normalizeGame(raw: unknown): FusionGame | null {
  if (raw === null || typeof raw !== 'object') return null
  const g = raw as Partial<FusionGame>
  if (!Array.isArray(g.cells) || g.cells.length !== SIZE * SIZE) return null
  if (!g.cells.every((v) => v === 0 || (typeof v === 'number' && isPowerOfTwo(v) && v <= 2 ** 20))) return null
  const score = typeof g.score === 'number' && Number.isInteger(g.score) && g.score >= 0 ? g.score : 0
  const moves = typeof g.moves === 'number' && Number.isInteger(g.moves) && g.moves >= 0 ? g.moves : 0
  const cells = g.cells as number[]
  return { cells: [...cells], score, moves, over: !canMove(cells) }
}
