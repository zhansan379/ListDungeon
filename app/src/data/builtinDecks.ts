import { XIAOLIN_INTERVIEW_DECKS } from './builtinDecksXiaolin';

export interface BuiltinCard {
  front: string;
  back: string;
  /** 内置牌组的章节名；添加时按首次出现顺序创建章节 */
  chapter?: string;
}

export interface BuiltinDeck {
  id: string;
  name: string;
  description: string;
  category: string;
  subcategory: string;
  /** 收藏数展示；没有真实数据的内置牌组可以不填 */
  stars?: string;
  /** 内置内容版本，用于判断是否需要更新 */
  version?: number;
  cards: BuiltinCard[];
}

export interface BuiltinCategory {
  key: string;
  label: string;
  subs: Array<{ key: string; label: string }>;
}

export const BUILTIN_CATEGORIES: BuiltinCategory[] = [
  { key: 'all', label: '全部', subs: [{ key: 'all', label: '全部' }] },
  {
    key: 'interview',
    label: '面试',
    subs: [
      { key: 'all', label: '全部' },
      { key: 'code', label: '编程' },
      { key: 'testing', label: '测试' },
      { key: 'os', label: '操作系统' },
      { key: 'db', label: '数据库' },
      { key: 'network', label: '计算机网络' },
      { key: 'algo', label: '算法' },
      { key: 'arch', label: '架构' },
      { key: 'tools', label: '工具' },
    ],
  },
];

export const BUILTIN_DECKS: BuiltinDeck[] = [...XIAOLIN_INTERVIEW_DECKS];
