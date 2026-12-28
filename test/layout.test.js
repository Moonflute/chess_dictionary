import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boardPositions, readerLayout, resizeBoard } from '../src/reader/layout.js'
import { boardAt, mergeFields, moveBoard, pageChange, patchFields, valueOf } from '../src/reader/study.js'
import { readRecord } from '../src/reader/sync.js'

const book = { id:'a'.repeat(64), schema:1, name:'Layout', count:5, fileId:'pdf', fields:{} }
const oldView = { zoom:1.4, ratio:57, trim:true, folded:false }

test('existing readers keep their default order and separate ratios for each axis', () => {
  assert.equal(readerLayout(oldView,true).position,'bottom')
  assert.equal(readerLayout(oldView,false).position,'right')
  for (const portrait of [true,false]) {
    for (const position of boardPositions) {
      const view = { ...oldView, position }
      const vertical = position==='top' || position==='bottom'
      const layout = readerLayout(view,portrait)
      assert.equal(layout.position,position)
      assert.equal(layout.vertical,vertical)
      assert.equal(layout.ratio,portrait===vertical ? 57 : 50)
      const resized = { ...view, [layout.ratioKey]:42 }
      assert.equal(readerLayout(resized,portrait).ratio,42)
      assert.equal(readerLayout({ ...resized,position:vertical?'left':'top' },portrait).ratio,
        portrait===vertical ? 50 : 57)
    }
  }
})

test('a drag towards the right or bottom grows only a left or top board', () => {
  for (const position of boardPositions) {
    const { first } = readerLayout({ position },false)
    const leading = position==='top' || position==='left'
    assert.equal(resizeBoard(50,9,first),leading ? 59 : 41)
    assert.equal(resizeBoard(54,-8,first),leading ? 46 : 62)
    assert.equal(resizeBoard(50,120,first),leading ? 75 : 25)
    assert.equal(resizeBoard(50,-120,first),leading ? 25 : 75)
  }
})

test('Drive accepts legacy views and merges the board toggle separately from layout changes', () => {
  const initial = patchFields(book,{ 'view:wide':oldView, 'view:vertical':oldView },1)
  assert.deepEqual(readRecord(initial,book.id).fields,initial.fields)
  const phone = patchFields(initial,{ boardEnabled:false, 'view:vertical':{ ...oldView,position:'top' } },2)
  const pc = patchFields(initial,{ 'view:wide':{ ...oldView,position:'left',alternateRatio:42 } },3)
  const merged = readRecord({ ...book,fields:mergeFields(phone.fields,pc.fields) },book.id)
  assert.equal(valueOf(merged,'boardEnabled'),false)
  assert.equal(valueOf(merged,'view:vertical').position,'top')
  assert.equal(valueOf(merged,'view:wide').position,'left')
  assert.equal(valueOf(merged,'view:wide').alternateRatio,42)
  for (const patch of [{ position:'center' },{ position:[] },{ alternateRatio:12 },{ alternateRatio:'50' }]) {
    const changed=patchFields(book,{ 'view:wide':{ ...oldView,...patch }, boardEnabled:'off' })
    assert.deepEqual(readRecord(changed,book.id).fields,{})
  }
})

test('reading with the board off saves progress without propagating unrelated moves', () => {
  const line = moveBoard(boardAt(book,1),{ type:'play',san:'e4' })
  const disabled = patchFields(book,{ boardEnabled:false, 'board:1':line })
  assert.deepEqual(pageChange(disabled,2,.2),{ current:{ page:2, offset:.2 } })
  const enabled = patchFields(disabled,{ boardEnabled:true })
  assert.deepEqual(boardAt(enabled,1),line)
  assert.deepEqual(pageChange(enabled,2)['board:2'],line)
})
