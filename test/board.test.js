import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Chess } from 'chess.js'
import { boardSquares, knightTransform, legalTargets, squareAt } from '../src/boardMoves.js'
import { replay } from '../src/position.js'

test('all 64 pointer targets follow the view, including fractional and outside edges', () => {
  const rect = { left: 13.25, top: 92.5, width: 331.5, height: 331.5 }
  for (const side of ['white', 'black']) {
    const squares = boardSquares(side)
    const hit = (x, y) => squareAt(squares, rect, rect.left + x, rect.top + y)
    for (let col = 0; col < 8; col++) {
      for (let row = 0; row < 8; row++) {
        const file = (side === 'white' ? 'abcdefgh' : 'hgfedcba')[col]
        const rank = side === 'white' ? 8 - row : 1 + row
        assert.equal(hit((col + 0.5) * rect.width / 8, (row + 0.5) * rect.height / 8), file + rank)
      }
    }
    assert.equal(hit(0, 0), side === 'white' ? 'a8' : 'h1')
    for (const [x, y] of [[-1, 5], [10, -1], [rect.width, 0], [10, rect.height]]) assert.equal(hit(x, y), null)
  }
})

test('knight arrows take their long leg first in both orientations', () => {
  for (const side of ['white', 'black']) {
    const squares = boardSquares(side)
    const from = squares.indexOf('d4')
    for (const square of ['b5','c6','e6','f5','f3','e2','c2','b3']) {
      const to = squares.indexOf(square)
      const dx = to % 8 - from % 8, dy = (to >> 3) - (from >> 3)
      const transform = knightTransform(dx, dy)
      const values = transform.match(/-?\d+/g).map(Number)
      const [a,b,c,d] = values.length === 2 ? [values[0],0,0,values[1]] : values
      assert.deepEqual([2*a+c, 2*b+d], [dx,dy])
      assert.equal(Math.abs(a*dx + b*dy), 2)
    }
  }
  for (const [x,y] of [[0,0],[0,2],[1,1],[-3,2]]) assert.equal(knightTransform(x,y), null)
})

test('legal board moves depend on the selected piece and turn, including off-book positions', () => {
  const game = new Chess()
  assert.deepEqual([...legalTargets(game, 'e2').keys()], ['e3', 'e4'])
  assert.equal(legalTargets(game, 'e7').size, 0)
  assert.equal(legalTargets(game, 'a1').size, 0)
  assert.equal(legalTargets(game, 'g1').has('g3'), false)
  for (const [from, to] of [['h2','h4'], ['b7','b5'], ['h4','h5'], ['b5','b4']]) {
    const san = legalTargets(game, from).get(to)[0].san
    game.move(san)
  }
  assert.equal(legalTargets(game, 'h5').get('h6')[0].san, 'h6')
  const pinned = new Chess('4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1')
  assert.equal(legalTargets(pinned, 'e2').has('d2'), false)
})

test('board supports captures, en passant, both castling sides and four promotions', () => {
  const game = replay(['e4', 'a6', 'e5', 'd5'])
  const capture = legalTargets(game, 'e5').get('d6')[0]
  assert.ok(capture.isEnPassant())
  game.move(capture.san)
  assert.equal(game.get('d5'), undefined)
  assert.equal(game.get('d6').color, 'w')
  const castle = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')
  assert.equal(legalTargets(castle, 'e1').get('g1')[0].san, 'O-O')
  assert.equal(legalTargets(castle, 'e1').get('c1')[0].san, 'O-O-O')
  const promotion = new Chess('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1')
  const choices = legalTargets(promotion, 'a7')
  assert.deepEqual(choices.get('a8').map(m => m.promotion).sort(), ['b', 'n', 'q', 'r'])
  assert.ok(choices.get('b8').every(m => m.isCapture()))
  promotion.move(choices.get('b8').find(m => m.promotion === 'n').san)
  assert.equal(promotion.get('b8').type, 'n')
})
