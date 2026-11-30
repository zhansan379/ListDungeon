export interface BuiltinCard {
  front: string;
  back: string;
}

export interface BuiltinDeck {
  id: string;
  name: string;
  description: string;
  category: string;
  subcategory: string;
  stars: string;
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
    key: 'english',
    label: '英语',
    subs: [
      { key: 'all', label: '全部' },
      { key: 'vocab', label: '词汇' },
      { key: 'writing', label: '写作' },
    ],
  },
  {
    key: 'coding',
    label: '编程',
    subs: [
      { key: 'all', label: '全部' },
      { key: 'types', label: '类型' },
      { key: 'engineering', label: '工程' },
    ],
  },
  {
    key: 'exam',
    label: '考研',
    subs: [
      { key: 'all', label: '全部' },
      { key: 'politics', label: '马原' },
      { key: 'history', label: '史纲' },
    ],
  },
];

export const BUILTIN_DECKS: BuiltinDeck[] = [
  {
    id: 'builtin-en-vocab',
    name: '英语词汇 · 雅思核心',
    description: '高频学术词汇与常见搭配，适合作为每天的新卡来源。',
    category: 'english',
    subcategory: 'vocab',
    stars: '1.2k',
    cards: [
      {
        front: 'ubiquitous',
        back: 'adj. 无处不在的；普遍存在的。例：Smartphones have become ubiquitous in modern life.',
      },
      {
        front: 'mitigate',
        back: 'v. 减轻、缓和（不良影响）。搭配：mitigate the risk / mitigate the impact。',
      },
      {
        front: 'resilient',
        back: 'adj. 有韧性的；能迅速恢复的。搭配：a resilient community / a resilient economy。',
      },
      {
        front: 'trade-off',
        back: 'n. 权衡；取舍。例：There is a trade-off between speed and accuracy.',
      },
      {
        front: 'carbon footprint',
        back: '碳足迹：个人、组织或产品在全生命周期中产生的温室气体排放总量。',
      },
    ],
  },
  {
    id: 'builtin-en-writing',
    name: '英语写作 · 学术表达',
    description: '把观点、让步、数据和结尾写清楚的常用句式。',
    category: 'english',
    subcategory: 'writing',
    stars: '860',
    cards: [
      {
        front: '如何写让步段？',
        back: '先承认对立观点的合理之处，再用 but / however 转到自己的立场：Admittedly, ..., but this does not mean ...。',
      },
      {
        front: '如何避免重复用词？',
        back: '用同义替换而不是反复堆同一个词：important → crucial / vital / significant；show → demonstrate / indicate / reveal。',
      },
      {
        front: '如何写数据描述句？',
        back: '先给趋势，再给数字，再给对比：The figure rose steadily from 20% in 2010 to 45% in 2020, nearly double that of ...。',
      },
      {
        front: '如何结尾回扣观点？',
        back: '不要引入新信息；用 In conclusion / Overall 重申立场，并给出一个可执行的建议或影响。',
      },
    ],
  },
  {
    id: 'builtin-ts-types',
    name: 'TypeScript 类型体操',
    description: '条件类型、映射类型和 infer 的核心用法。',
    category: 'coding',
    subcategory: 'types',
    stars: '2.1k',
    cards: [
      {
        front: 'infer 用来做什么？',
        back: '在条件类型里推断并提取类型：type Element<T> = T extends (infer U)[] ? U : never。',
      },
      {
        front: '条件类型是什么？',
        back: '形如 T extends U ? X : Y，按类型关系在编译期选择分支；配合泛型可以做类型级计算。',
      },
      {
        front: '映射类型是什么？',
        back: '遍历一个类型的键生成新类型：{ [K in keyof T]: T[K] }；常用修饰符 readonly 和 ?。',
      },
      {
        front: 'keyof 的作用？',
        back: '取出对象类型所有公开键的联合类型；常与泛型约束 K extends keyof T 搭配。',
      },
      {
        front: '什么是分布式条件类型？',
        back: '当条件类型作用于裸类型参数且传入联合类型时，会逐个成员分配：T extends U ? X : Y 对 A | B 分别求值。',
      },
    ],
  },
  {
    id: 'builtin-engineering',
    name: '前端工程化清单',
    description: '依赖、幂等、构建与发布里最容易踩的坑。',
    category: 'coding',
    subcategory: 'engineering',
    stars: '740',
    cards: [
      {
        front: '为什么要锁定依赖版本？',
        back: '避免上游小版本升级带来不可复现的行为；用 lockfile 固定整棵依赖树，CI 用 npm ci 而不是 npm install。',
      },
      {
        front: '什么是幂等？',
        back: '同一个操作执行一次和执行多次，最终状态一致；重试、补偿和去重都依赖它。',
      },
      {
        front: '为什么要区分构建时和运行时？',
        back: '构建时决定产物内容和环境变量替换，运行时决定用户环境；混用会导致配置泄漏或产物不可复现。',
      },
      {
        front: '灰度发布看哪些指标？',
        back: '错误率、延迟分位数、核心转化和资源使用；先小流量观察，再逐步放量，保留一键回滚。',
      },
    ],
  },
  {
    id: 'builtin-exam-politics',
    name: '考研政治 · 马原核心',
    description: '矛盾、量变质变、实践与认识的高频考点。',
    category: 'exam',
    subcategory: 'politics',
    stars: '3.4k',
    cards: [
      {
        front: '矛盾的普遍性与特殊性是什么关系？',
        back: '普遍性寓于特殊性之中，特殊性包含普遍性；二者在一定条件下相互转化。',
      },
      {
        front: '量变与质变的辩证关系？',
        back: '量变是质变的必要准备，质变是量变的必然结果；质变又为新的量变开辟道路。',
      },
      {
        front: '实践与认识的关系？',
        back: '实践是认识的来源、动力、检验标准和目的；认识反作用于实践，正确的认识指导实践。',
      },
      {
        front: '社会存在与社会意识的关系？',
        back: '社会存在决定社会意识，社会意识具有相对独立性，并能反作用于社会存在。',
      },
      {
        front: '否定之否定规律说明什么？',
        back: '事物发展是螺旋式上升、波浪式前进；经过两次否定，在更高阶段实现自我完善。',
      },
    ],
  },
  {
    id: 'builtin-exam-history',
    name: '考研政治 · 史纲时间线',
    description: '用关键节点串起近代史的主线。',
    category: 'exam',
    subcategory: 'history',
    stars: '2.8k',
    cards: [
      {
        front: '鸦片战争的历史意义？',
        back: '中国开始沦为半殖民地半封建社会，是中国近代史的起点，也促使先进中国人开始探索救亡图存。',
      },
      {
        front: '五四运动为什么是转折点？',
        back: '工人阶级登上政治舞台，马克思主义在中国广泛传播，为中国共产党的成立做了思想和干部准备。',
      },
      {
        front: '遵义会议解决了什么问题？',
        back: '在军事上和组织上纠正了“左”倾错误，确立了毛泽东在党和红军中的领导地位，是生死攸关的转折点。',
      },
      {
        front: '改革开放的起点是什么？',
        back: '1978 年党的十一届三中全会，重新确立解放思想、实事求是的思想路线，把工作重心转移到经济建设上来。',
      },
    ],
  },
];
