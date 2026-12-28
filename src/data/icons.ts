export type IconId =
  | 'none'
  | 'heart'
  | 'star'
  | 'flower'
  | 'moon'
  | 'crown'
  | 'butterfly'
  | 'cloud'
  | 'paw'
  | 'clover'
  | 'snowflake';

export interface IconMeta {
  id: IconId;
  label: string;
  /** SVG path strings in a 0..100 x 0..100 viewBox (Y down, standard SVG) */
  paths: string[];
}

export const STUDIO_ICONS: IconMeta[] = [
  {
    id: 'none',
    label: 'None',
    paths: [],
  },
  {
    id: 'heart',
    label: 'Heart',
    paths: [
      'M 50 86 C 46 82 14 60 14 36 C 14 21 25 12 37 12 C 44 12 48 16 50 21 C 52 16 56 12 63 12 C 75 12 86 21 86 36 C 86 60 54 82 50 86 Z',
    ],
  },
  {
    id: 'star',
    label: 'Star',
    paths: [
      'M 50 8 L 62 35 L 91 38 L 69 57 L 76 86 L 50 71 L 24 86 L 31 57 L 9 38 L 38 35 Z',
    ],
  },
  {
    id: 'flower',
    label: 'Flower',
    paths: [
      // 5 plump petals unioned with center disc
      'M 50 10 C 61 10 66 24 58 36 C 72 28 88 33 88 46 C 88 57 74 63 62 56 C 71 69 68 86 55 88 C 44 89 37 78 44 65 C 31 75 15 72 13 59 C 11 48 23 41 36 47 C 24 38 25 22 36 16 C 41 12 45 10 50 10 Z',
      'M 50 35 C 58.3 35 65 41.7 65 50 C 65 58.3 58.3 65 50 65 C 41.7 65 35 58.3 35 50 C 35 41.7 41.7 35 50 35 Z',
    ],
  },
  {
    id: 'moon',
    label: 'Moon',
    paths: [
      'M 64 14 C 42 14 22 31 22 53 C 22 74 39 90 61 90 C 72 90 82 85 88 77 C 81 79 74 79 67 76 C 51 69 44 50 51 34 C 55 25 62 19 71 16 C 68.7 14.7 66.4 14 64 14 Z',
    ],
  },
  {
    id: 'crown',
    label: 'Crown',
    paths: [
      'M 14 78 L 10 34 L 31 50 L 50 20 L 69 50 L 90 34 L 86 78 Z',
      'M 16 82 L 84 82 L 84 90 L 16 90 Z',
    ],
  },
  {
    id: 'butterfly',
    label: 'Butterfly',
    paths: [
      // Left wings
      'M 48 44 C 42 22 18 12 12 26 C 7 38 18 52 34 54 C 19 58 14 74 24 83 C 34 91 46 78 48 62 Z',
      // Right wings
      'M 52 44 C 58 22 82 12 88 26 C 93 38 82 52 66 54 C 81 58 86 74 76 83 C 66 91 54 78 52 62 Z',
      // Center body
      'M 50 24 C 54 24 56 32 56 52 C 56 72 54 84 50 84 C 46 84 44 72 44 52 C 44 32 46 24 50 24 Z',
    ],
  },
  {
    id: 'cloud',
    label: 'Cloud',
    paths: [
      'M 26 78 L 76 78 C 86 78 92 70 92 61 C 92 52 85 45 76 45 C 75 31 64 21 50 21 C 38 21 28 29 25 40 C 15 41 8 49 8 59 C 8 70 16 78 26 78 Z',
    ],
  },
  {
    id: 'paw',
    label: 'Paw',
    paths: [
      // Main pad
      'M 50 48 C 63 48 74 58 76 71 C 78 81 69 88 60 85 C 55 83 52 82 50 82 C 48 82 45 83 40 85 C 31 88 22 81 24 71 C 26 58 37 48 50 48 Z',
      // 4 toe beans
      'M 22 36 C 28 36 32 43 31 50 C 30 56 24 60 18 58 C 12 56 10 49 12 42 C 14 38 18 36 22 36 Z',
      'M 39 18 C 45 18 49 25 48 33 C 47 40 41 44 35 42 C 29 40 27 33 29 26 C 31 20 35 18 39 18 Z',
      'M 61 18 C 65 18 69 20 71 26 C 73 33 71 40 65 42 C 59 44 53 40 52 33 C 51 25 55 18 61 18 Z',
      'M 78 36 C 82 36 86 38 88 42 C 90 49 88 56 82 58 C 76 60 70 56 69 50 C 68 43 72 36 78 36 Z',
    ],
  },
  {
    id: 'clover',
    label: 'Clover',
    paths: [
      // 4 plump leaves + stem
      'M 50 46 C 36 34 32 14 50 14 C 68 14 64 34 50 46 Z',
      'M 54 50 C 66 36 86 32 86 50 C 86 68 66 64 54 50 Z',
      'M 50 54 C 64 66 68 84 50 84 C 32 84 36 66 50 54 Z',
      'M 46 50 C 34 64 14 68 14 50 C 14 32 34 36 46 50 Z',
      'M 47 58 L 53 58 L 55 92 L 45 92 Z',
    ],
  },
  {
    id: 'snowflake',
    label: 'Snowflake',
    paths: [
      // Sturdy 6-arm print-friendly snowflake
      'M 45 8 L 55 8 L 55 92 L 45 92 Z',
      'M 11 33 L 16 24 L 89 67 L 84 76 Z',
      'M 84 24 L 89 33 L 16 76 L 11 67 Z',
      'M 50 32 L 66 41 L 66 59 L 50 68 L 34 59 L 34 41 Z',
    ],
  },
];

export const ICON_MAP: Record<IconId, IconMeta> = Object.fromEntries(
  STUDIO_ICONS.map((icon) => [icon.id, icon]),
) as Record<IconId, IconMeta>;
