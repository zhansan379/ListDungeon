import common from './common';
import components from './components';
import domain from './domain';
import festivals from './festivals';
import focus from './focus';
import growth from './growth';
import mottos from './mottos';
import note from './note';
import platform from './platform';
import quest from './quest';
import review from './review';
import settings from './settings';
import skill from './skill';

const zhCN = {
  common,
  settings,
  quest,
  focus,
  skill,
  review,
  growth,
  mottos,
  note,
  components,
  domain,
  platform,
  festivals,
};

export type Messages = typeof zhCN;
export default zhCN;
