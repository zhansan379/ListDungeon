import { describe, expect, it } from 'vitest';
import {
  parseFlashcard,
  plainFlashcardText,
  renderMarkdown,
} from '../src/utils/flashcardMarkdown';

describe('flashcard markdown', () => {
  it('splits single-line and multi-line answer lines', () => {
    const inline = parseFlashcard('Question::Answer', '');
    expect(inline.question).toBe('Question');
    expect(inline.answer).toBe('Answer');

    const multiline = parseFlashcard('Question\n?\nAnswer', '');
    expect(multiline.question).toBe('Question');
    expect(multiline.answer).toBe('Answer');

    const appended = parseFlashcard('Question::Answer', 'More');
    expect(appended.answer).toBe('Answer\n\nMore');
  });

  it('renders cloze as blank before reveal and text after reveal', () => {
    const parsed = parseFlashcard('什么是 {{测试效应}}？', '');
    expect(parsed.questionHtml).toContain('color:transparent');
    expect(parsed.questionRevealedHtml).toContain('测试效应');
    expect(parsed.questionRevealedHtml).not.toContain('color:transparent');
  });

  it('renders highlight syntax', () => {
    const html = renderMarkdown('这是 ==重点== 内容', 'question');
    expect(html).toContain('background:rgba(128,128,128,0.18)');
    expect(html).toContain('重点');
  });

  it('extracts choice options and the correct answer', () => {
    const parsed = parseFlashcard(
      '下面哪个是正确答案？\n- [ ] 错误选项\n- [x] 正确选项\n- [ ] 另一个错误',
      '',
    );
    expect(parsed.isChoice).toBe(true);
    expect(parsed.question).toBe('下面哪个是正确答案？');
    expect(parsed.choices).toHaveLength(3);
    expect(parsed.choices[1]?.correct).toBe(true);
    expect(parsed.choices[0]?.correct).toBe(false);
  });

  it('strips special syntax for list previews', () => {
    expect(plainFlashcardText('==重点== 和 {{填空}}\n- [x] 选项')).toBe(
      '重点 和 填空 选项',
    );
  });
});
