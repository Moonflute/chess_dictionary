export const samples = [
  ['italian', '이탈리안 게임', '오프닝', 'The Italian Game', 'B'],
  ['fork', '나이트 포크', '전술', 'The Knight Fork', 'N'],
  ['rook', '룩의 활용', '전략', 'Active Rooks', 'R'],
  ['king', '킹과 폰 엔딩', '엔드게임', 'King and Pawn', 'K'],
].map(([id, name, subject, english, piece]) => ({
  id, name, subject, english, piece, count: 3, sample: true, fields: {},
}))
