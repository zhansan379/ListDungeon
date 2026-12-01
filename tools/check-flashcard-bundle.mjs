import { readFileSync, statSync } from 'node:fs';

const path = process.argv[2] ?? 'flashcards/xiaolin-interview/mysql.json';
const bundle = JSON.parse(readFileSync(path, 'utf8'));
const cards = bundle.data.card;
const ids = new Set(cards.map((c) => c.id));
const fronts = new Set();
const special = [];
let dupFronts = 0;
for (const card of cards) {
  if (fronts.has(card.front)) dupFronts += 1;
  fronts.add(card.front);
  if (/:{2}|==|\{\{|^\s*[-*]\s+\[[ xX]\]/.test(card.front)) special.push(card.front);
}
const lens = cards.map((c) => c.back.length).sort((a, b) => a - b);
console.log('cards', cards.length, '| unique ids', ids.size, '| dup fronts', dupFronts);
console.log('back len min/median/max', lens[0], lens[Math.floor(lens.length / 2)], lens.at(-1));
console.log('special fronts', special);
console.log(
  'decks',
  bundle.data.deck.map((d) => `${d.name}${d.parent_id ? '(chapter)' : '(deck)'}`).join(' | '),
);
const byChapter = {};
for (const card of cards) byChapter[card.chapter_id] = (byChapter[card.chapter_id] ?? 0) + 1;
console.log('per chapter', byChapter);
console.log('json bytes', statSync(path).size);
