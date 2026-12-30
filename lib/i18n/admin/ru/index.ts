/**
 * Russian admin dictionary (implements `AdminDictionary` in
 * `lib/i18n/admin/index.ts`). Based on @ETUKIN's contribution in #991.
 */

import { common } from './common';
import { shell } from './shell';
import { settings } from './settings';
import { diagnostics } from './diagnostics';
import { doctor } from './doctor';
import { visitors } from './visitors';
import { system } from './system';
import { pages } from './pages';
import { journal } from './journal';
import { pickers } from './pickers';

export const adminRu = {
  dateLocale: 'ru-RU',
  common,
  shell,
  settings,
  diagnostics,
  doctor,
  visitors,
  system,
  pages,
  journal,
  pickers,
};
