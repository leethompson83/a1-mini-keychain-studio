import { useState } from 'react';
import { TEMPLATES, type TemplateId, type TemplateMeta } from '../data/templates';
import { useStudioStore } from '../store/useStudioStore';

function TemplateGlyph({ id, active }: { id: TemplateId; active: boolean }) {
  const stroke = active ? '#00AE42' : '#475569';
  const fill = active ? 'rgba(0, 174, 66, 0.14)' : 'rgba(148, 163, 184, 0.16)';

  return (
    <svg viewBox="0 0 40 32" className="h-7 w-9 shrink-0" fill="none">
      {id === 'names' && (
        <>
          <rect x="4" y="8" width="32" height="16" rx="8" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <text x="20" y="19" textAnchor="middle" fontSize="8.5" fontWeight="800" fill={stroke}>ABC</text>
        </>
      )}
      {id === 'initial_name' && (
        <>
          <text x="20" y="23" textAnchor="middle" fontSize="22" fontWeight="900" fill={fill} stroke={stroke} strokeWidth="1">A</text>
          <rect x="6" y="13" width="28" height="8" rx="3" fill="#ffffff" stroke={stroke} strokeWidth="1.5" />
        </>
      )}
      {id === 'initial_name_v2' && (
        <>
          <circle cx="20" cy="16" r="12" fill={fill} stroke={stroke} strokeWidth="1.6" />
          <rect x="4" y="12" width="32" height="8" rx="3" fill="#ffffff" stroke={stroke} strokeWidth="1.6" />
        </>
      )}
      {id === 'football_jersey' && (
        <>
          <path d="M14 4 L20 7 L26 4 L36 10 L32 16 L28 14 L28 28 L12 28 L12 14 L8 16 L4 10 Z" fill={fill} stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
          <text x="20" y="22" textAnchor="middle" fontSize="9" fontWeight="800" fill={stroke}>10</text>
        </>
      )}
      {id === 'pet_tag' && (
        <path d="M11 11 A4 4 0 1 1 11 16 L11 16 A4 4 0 1 1 11 21 L29 21 A4 4 0 1 1 29 16 A4 4 0 1 1 29 11 Z" fill={fill} stroke={stroke} strokeWidth="1.7" />
      )}
      {id === 'dog_tag' && (
        <>
          <rect x="5" y="7" width="30" height="18" rx="9" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <rect x="8" y="10" width="24" height="12" rx="6" stroke={stroke} strokeWidth="1" strokeDasharray="2 1" />
        </>
      )}
      {id === 'christmas_bauble' && (
        <>
          <rect x="16" y="3" width="8" height="4" rx="1" fill={stroke} />
          <circle cx="20" cy="18" r="11" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <path d="M11 18 H29" stroke={stroke} strokeWidth="1.2" />
        </>
      )}
      {id === 'articulated' && (
        <>
          <rect x="3" y="9" width="10" height="14" rx="4" fill={fill} stroke={stroke} strokeWidth="1.6" />
          <rect x="15" y="9" width="10" height="14" rx="4" fill={fill} stroke={stroke} strokeWidth="1.6" />
          <rect x="27" y="9" width="10" height="14" rx="4" fill={fill} stroke={stroke} strokeWidth="1.6" />
          <path d="M13 16 H15 M25 16 H27" stroke={stroke} strokeWidth="2.2" />
        </>
      )}
      {id === 'couple_heart' && (
        <path d="M20 27 C17 24 7 18 7 11 C7 7 10.5 4.5 14.5 4.5 C17 4.5 19 6 20 8 C21 6 23 4.5 25.5 4.5 C29.5 4.5 33 7 33 11 C33 18 23 24 20 27 Z" fill={fill} stroke={stroke} strokeWidth="1.8" />
      )}
      {id === 'licence_plate' && (
        <>
          <rect x="4" y="7" width="32" height="18" rx="2.5" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <circle cx="8" cy="10.5" r="1" fill={stroke} />
          <circle cx="32" cy="10.5" r="1" fill={stroke} />
          <line x1="10" y1="18" x2="30" y2="18" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}
      {id === 'music_player' && (
        <>
          <rect x="10" y="3" width="20" height="26" rx="3" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <rect x="13" y="6" width="14" height="10" rx="1.5" stroke={stroke} strokeWidth="1.2" />
          <polygon points="18,21 23,23.5 18,26" fill={stroke} />
        </>
      )}
      {id === 'logo_qr' && (
        <>
          <rect x="9" y="3" width="22" height="26" rx="3" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <rect x="12" y="6" width="5" height="5" stroke={stroke} strokeWidth="1.4" />
          <rect x="23" y="6" width="5" height="5" stroke={stroke} strokeWidth="1.4" />
          <rect x="12" y="16" width="5" height="5" stroke={stroke} strokeWidth="1.4" />
          <rect x="21" y="15" width="3" height="3" fill={stroke} />
          <rect x="25" y="18" width="3" height="3" fill={stroke} />
        </>
      )}
      {id === 'business_card' && (
        <>
          <rect x="4" y="6" width="32" height="20" rx="2.5" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <line x1="9" y1="13" x2="25" y2="13" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
          <line x1="9" y1="19" x2="31" y2="19" stroke={stroke} strokeWidth="1.3" strokeLinecap="round" />
        </>
      )}
      {id === 'backpack' && (
        <>
          <path d="M16 7 C16 3.5 24 3.5 24 7" stroke={stroke} strokeWidth="1.8" />
          <rect x="10" y="7" width="20" height="21" rx="6" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <rect x="13" y="17" width="14" height="8" rx="2.5" stroke={stroke} strokeWidth="1.3" />
        </>
      )}
      {id === 'spinner' && (
        <>
          <circle cx="20" cy="4.5" r="2.2" stroke={stroke} strokeWidth="1.4" />
          <circle cx="20" cy="17.5" r="10.5" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <circle cx="20" cy="17.5" r="7.2" fill="#ffffff" stroke={stroke} strokeWidth="1.3" />
          <line x1="9.5" y1="17.5" x2="12.8" y2="17.5" stroke={stroke} strokeWidth="1.6" />
          <line x1="27.2" y1="17.5" x2="30.5" y2="17.5" stroke={stroke} strokeWidth="1.6" />
        </>
      )}
      {id === 'kimono' && (
        <>
          <path d="M15 4 L20 9 L25 4 L36 6 L36 16 L28 16 L28 28 L12 28 L12 16 L4 16 L4 6 Z" fill={fill} stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
          <rect x="12" y="16" width="16" height="3.2" fill={stroke} />
        </>
      )}
      {id === 'clicker' && (
        <>
          <circle cx="4.5" cy="16" r="2.2" stroke={stroke} strokeWidth="1.4" />
          <rect x="7" y="9" width="29" height="14" rx="3" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <rect x="10" y="12" width="6.5" height="8" rx="1.2" fill="#ffffff" stroke={stroke} strokeWidth="1.2" />
          <rect x="18.2" y="12" width="6.5" height="8" rx="1.2" fill="#ffffff" stroke={stroke} strokeWidth="1.2" />
          <rect x="26.5" y="12" width="6.5" height="8" rx="1.2" fill="#ffffff" stroke={stroke} strokeWidth="1.2" />
        </>
      )}
      {id === 'can_opener' && (
        <>
          <rect x="4" y="7" width="32" height="18" rx="8" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <rect x="24" y="11" width="8.5" height="10" rx="2.5" fill="#ffffff" stroke={stroke} strokeWidth="1.4" />
          <line x1="9" y1="16" x2="20" y2="16" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        </>
      )}
      {id === 'freeform' && (
        <>
          <rect x="5" y="6" width="30" height="20" rx="4" fill={fill} stroke={stroke} strokeWidth="1.6" strokeDasharray="3 1.5" />
          <circle cx="14" cy="15" r="3.5" fill={stroke} />
          <path d="M22 12 H30 M22 17 H28 M26 9 V21" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

const CATEGORIES: Array<'All' | TemplateMeta['category']> = [
  'All',
  'Classic',
  'Sports & Pets',
  'Novelty',
  'Maker & Promo',
];

export function TemplateGallery() {
  const templateId = useStudioStore((s) => s.templateId);
  const setTemplate = useStudioStore((s) => s.setTemplate);
  const [cat, setCat] = useState<'All' | TemplateMeta['category']>('All');

  const filtered = cat === 'All' ? TEMPLATES : TEMPLATES.filter((t) => t.category === cat);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCat(c)}
            className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
              cat === c
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {filtered.map((tpl) => {
          const active = tpl.id === templateId;
          return (
            <button
              key={tpl.id}
              id={`template-${tpl.id}`}
              type="button"
              onClick={() => setTemplate(tpl.id)}
              className={`flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-center transition-all ${
                active
                  ? 'border-[#00AE42] bg-emerald-50/75 text-emerald-950 shadow-2xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              }`}
              title={`${tpl.name} (${tpl.sizingMode === 'fixed' ? 'Auto-fit text' : 'Flexible width'})`}
            >
              <TemplateGlyph id={tpl.id} active={active} />
              <span className="line-clamp-1 text-[10px] font-semibold leading-tight">
                {tpl.shortLabel}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
