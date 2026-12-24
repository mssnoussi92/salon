// The words that providers write genres in, v1 (US-64; DESIGN.md §3). DATA, tuned as the other rules
// are, in a data pull request with tests, bumping `dataVersion`: an index made by an older version
// counts as old. Panels copy the genres of the public databases, in the language of the panel, so
// these are those databases' own words in English, French and Arabic, and nothing else: no real
// provider's list was read (OD-08).
//
// Left out, because they are no reason to choose a film tonight: TV movie, talk, news, reality, soap.
import type { GenreId } from './types.ts';

export interface GenreRules {
  readonly dataVersion: number;
  /** What stands between two genres. A dash does only between two spaces: `Sci-Fi`. */
  readonly separators: RegExp;
  readonly words: Readonly<Record<GenreId, readonly string[]>>;
}

export const GENRE_RULES: GenreRules = {
  dataVersion: 1,
  separators: /[,;/|&،؛]| - | et | and | و /i,
  words: {
    action: ['Action', 'Adventure', 'Aventure', 'حركة', 'أكشن', 'مغامرة', 'مغامرات'],
    animation: ['Animation', 'Animated', 'Dessin animé', 'رسوم متحركة', 'أنمي', 'Anime'],
    comedy: ['Comedy', 'Comédie', 'Humour', 'كوميديا', 'كوميدي'],
    crime: ['Crime', 'Policier', 'جريمة'],
    documentary: ['Documentary', 'Documentaire', 'وثائقي'],
    drama: ['Drama', 'Drame', 'دراما'],
    family: ['Family', 'Familial', 'Famille', 'Kids', 'Children', 'Enfants', 'عائلي', 'أطفال'],
    fantasy: ['Fantasy', 'Fantastique', 'Fantaisie', 'فانتازيا', 'خيال'],
    history: ['History', 'Historical', 'Histoire', 'Historique', 'تاريخ', 'تاريخي'],
    horror: ['Horror', 'Horreur', 'Épouvante', 'رعب'],
    music: ['Music', 'Musical', 'Musique', 'Comédie musicale', 'موسيقى', 'موسيقي'],
    romance: ['Romance', 'Romantic', 'Romantique', 'رومانسية', 'رومانسي'],
    'science-fiction': ['Science Fiction', 'Sci-Fi', 'SciFi', 'SF', 'خيال علمي'],
    thriller: ['Thriller', 'Mystery', 'Mystère', 'Suspense', 'إثارة', 'غموض', 'تشويق'],
    war: ['War', 'Guerre', 'حرب', 'حربي'],
    western: ['Western', 'غربي', 'ويسترن'],
  },
};
