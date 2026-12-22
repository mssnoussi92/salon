// « Que regarde votre famille ? » in French (US-63a). Draft wording: someone at home checks the
// French (05 §10.2). A narrow no-break space (U+202F) before ? and : (05 §7.6). The three language
// names keep their own words, as in English (US-63 AC2).
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';
import type { languagesEn } from './messages.en.ts';

export const languagesFr = {
  'languages.title': 'Que regarde votre famille ?',
  'languages.intro':
    'Salon affiche les catégories dans ces langues. Vous pourrez changer cela plus tard dans les Réglages.',
  'languages.switches': 'Langues',
  'languages.switch.fr': 'Français',
  'languages.switch.ar': 'العربية',
  'languages.switch.en': 'English',
  'languages.switch.sub': 'Sous-titré',
  'languages.save': 'Enregistrer et continuer',

  'languages.status.all':
    'Les quatre sont activés : toutes les catégories dans ces langues, plus celles « Pas sûr ».',
  'languages.status.some': (names: string) =>
    `${names} : toutes les catégories correspondantes, plus celles « Pas sûr ».`,
  'languages.status.none':
    'Seules les catégories « Pas sûr » et celles que vous cochez seront affichées.',
  'languages.status.and': (first: string, last: string) => `${first} et ${last}`,
  'languages.status.off': (name: string, n: number) =>
    `${isolate(name)} désactivé · ${plural('fr', n, { one: '# catégorie décochée', other: '# catégories décochées' })}`,
  'languages.status.on': (name: string, n: number) =>
    `${isolate(name)} activé · ${plural('fr', n, { one: '# catégorie cochée', other: '# catégories cochées' })}`,
  'languages.status.failed':
    'Les listes de catégories n’ont pas pu être chargées. Votre choix s’appliquera dès qu’elles le seront.',

  'languages.review': 'Catégories',
  'languages.sections': 'Rubriques',
  'languages.section.live': 'TV en direct',
  'languages.section.movie': 'Films',
  'languages.section.series': 'Séries',
  'languages.group.yours': (n: string) => `Vos langues · ${n}`,
  'languages.group.notsure': (n: string) => `Pas sûr · ${n}`,
  'languages.group.other': (n: string) => `Autres langues · ${n}`,
  'languages.list.live': 'Catégories de TV en direct',
  'languages.list.movie': 'Catégories de films',
  'languages.list.series': 'Catégories de séries',
  'languages.adult':
    'Les catégories pour adultes ne sont pas listées ici. Voir Réglages → Contenu → Afficher les catégories pour adultes.',
  'languages.loading': 'Chargement des catégories…',
  'languages.empty.live': 'Ce fournisseur n’a aucune catégorie de TV en direct.',
  'languages.empty.movie': 'Ce fournisseur n’a aucune catégorie de films.',
  'languages.empty.series': 'Ce fournisseur n’a aucune catégorie de séries.',
  'languages.failed.live': 'Impossible de charger les catégories de TV en direct',
  'languages.failed.movie': 'Impossible de charger les catégories de films',
  'languages.failed.series': 'Impossible de charger les catégories de séries',
  'languages.failed.late':
    'Le fournisseur n’a pas encore répondu. La liste s’affichera ici dès sa réponse.',
  'languages.retry': 'Réessayer',
  'languages.unsaved': 'Cet appareil n’a pas pu enregistrer votre choix. Réessayez.',

  'languages.settings.title': 'Langues des contenus',
  'languages.settings.intro': 'Salon affiche les catégories dans ces langues.',
  'languages.back': 'Retour',
  'languages.servers': 'Choix pour',
  'languages.servers.shared': 'Les comptes du même serveur partagent ces choix.',
  'languages.status.server': (names: string) => `Choix de « ${names} » affichés.`,
  'languages.reset': 'Revenir au choix automatique',
  'languages.reset.none': 'Rien à rétablir',
  'languages.reset.changed': (n: number) =>
    plural('fr', n, {
      one: '# catégorie modifiée par vous',
      other: '# catégories modifiées par vous',
    }),
  'languages.reset.title': 'Rétablir vos choix de catégories ?',
  'languages.reset.sentence': (n: number) =>
    plural('fr', n, {
      one: 'La catégorie que vous avez modifiée à la main revient au choix automatique. Les quatre interrupteurs restent tels quels.',
      other:
        'Les # catégories que vous avez modifiées à la main reviennent au choix automatique. Les quatre interrupteurs restent tels quels.',
    }),
  'languages.reset.cancel': 'Annuler',
  'languages.reset.confirm': 'Rétablir',
  'languages.status.reset': (n: number) =>
    plural('fr', n, {
      one: '# catégorie revenue au choix automatique',
      other: '# catégories revenues au choix automatique',
    }),

  'languages.options': 'Options de la catégorie',
  'languages.options.hide': 'Masquer cette catégorie',
  'languages.options.cancel': 'Annuler',
  'languages.options.hidden': (name: string) =>
    `${isolate(name)} est masquée. Réglages → Langues des contenus la fait revenir.`,
  'languages.options.unsaved':
    'La catégorie reste affichée : cet appareil n’a pas pu enregistrer le choix.',
} satisfies typeof languagesEn;
