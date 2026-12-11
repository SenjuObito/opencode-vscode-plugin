/**
 * Hand-written announcements shown as the first page of the changelog dialog.
 *
 * Unlike `changelog.ts` (generated from CHANGELOG.md during the build), this
 * file is maintained by hand and is never overwritten. Add entries to
 * `ANNOUNCEMENTS`; each one is shown at most once because the dialog records
 * its `id` as seen when dismissed.
 *
 * Every text field is a complete record of all supported locales. TypeScript
 * rejects an entry that leaves a language out, so no announcement ever falls
 * back to English for a localized UI.
 *
 * Dates are local calendar dates in `YYYY-MM-DD` form and are inclusive. An
 * omitted `startDate` / `endDate` means "no bound". `priority` orders the list
 * (larger first); entries keep their array order when priorities tie.
 */
export const ANNOUNCEMENT_LOCALES = [
  'zh',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'es',
  'pt-BR',
  'ru',
  'hi',
] as const;

export type AnnouncementLocale = typeof ANNOUNCEMENT_LOCALES[number];
export type AnnouncementText = Record<AnnouncementLocale, string>;

export type AnnouncementActionKind = 'support' | 'external';

export interface AnnouncementAction {
  /**
   * `support` opens the plugin's own support page (Settings → Community);
   * `external` opens `url` in the system browser.
   */
  kind: AnnouncementActionKind;
  /** Required for `external` actions. */
  url?: string;
  label: AnnouncementText;
}

export interface AnnouncementEntry {
  /** Stable id used for the once-only dismissal. Never reuse it. */
  id: string;
  title: AnnouncementText;
  content: AnnouncementText;
  actions?: AnnouncementAction[];
  /** First day the announcement is active (`YYYY-MM-DD`, inclusive). */
  startDate?: string;
  /** Last day the announcement is active (`YYYY-MM-DD`, inclusive). */
  endDate?: string;
  /** Larger values show first. */
  priority?: number;
}

const SUPPORT_LABEL: AnnouncementText = {
  zh: '赞赏一杯奶茶',
  'zh-TW': '贊助一杯奶茶',
  en: 'Buy me a bubble tea',
  ja: 'ミルクティーをご支援',
  ko: '버블티 후원',
  fr: 'Offrir un bubble tea',
  es: 'Invitar a un bubble tea',
  'pt-BR': 'Pagar um bubble tea',
  ru: 'Угостить бабл-ти',
  hi: 'बबल टी का सहयोग करें',
};

const STAR_LABEL: AnnouncementText = {
  zh: '去 GitHub 点个 Star',
  'zh-TW': '去 GitHub 點個 Star',
  en: 'Star on GitHub',
  ja: 'GitHub で Star を付ける',
  ko: 'GitHub에서 Star 누르기',
  fr: 'Mettre une Star sur GitHub',
  es: 'Dar una Star en GitHub',
  'pt-BR': 'Dar uma Star no GitHub',
  ru: 'Поставить звезду на GitHub',
  hi: 'GitHub पर Star करें',
};

/**
 * Announcement content configured for this build.
 */
export const ANNOUNCEMENTS: AnnouncementEntry[] = [
  {
    id: 'support-2026-12',
    title: {
      zh: '如果这个项目帮到了你',
      'zh-TW': '如果這個專案幫到了你',
      en: 'If this project has helped you',
      ja: 'このプロジェクトが役に立ったなら',
      ko: '이 프로젝트가 도움이 되었다면',
      fr: 'Si ce projet vous a aidé',
      es: 'Si este proyecto te ha ayudado',
      'pt-BR': 'Se este projeto te ajudou',
      ru: 'Если этот проект вам помог',
      hi: 'अगर इस प्रोजेक्ट से आपको मदद मिली है',
    },
    content: {
      zh: `同为开发者，深知开发不易，用爱发电，如果你觉得这个插件帮到了你，欢迎赞赏一杯奶茶，金额不限；如果暂时不方便，去 GitHub 点一个 Star 对我也同样珍贵。

谢谢每一位使用者，赞赏者，也谢谢每一位愿意留下 Star 的同行。`,
      'zh-TW': `同為開發者，深知開發不易，用愛發電，如果你覺得這個外掛幫到了你，歡迎贊助一杯奶茶，金額不限；如果暫時不方便，去 GitHub 點一個 Star 對我也同樣珍貴。

謝謝每一位使用者、贊助者，也謝謝每一位願意留下 Star 的同行。`,
      en: `We are all developers and know how hard it is to build something. This project is made out of love, not for profit. If it has helped you, you are welcome to buy me a bubble tea — any amount helps. If that is not convenient right now, a Star on GitHub means just as much to me.

Thank you to every user and every supporter, and to everyone who leaves a Star.`,
      ja: `私たちはみんな開発者で、作ることの大変さを知っています。このプロジェクトはお金のためではなく、好きだから続けているものです。もし役に立ったなら、ミルクティー一杯のご支援をいただけると嬉しいです。金額は問いません。今は難しいという方も、GitHub で Star を付けていただくだけで、私にとって同じくらい嬉しいです。

使ってくださる皆さん、ご支援くださる皆さん、そして Star を残してくださる皆さんに感謝します。`,
      ko: `우리는 모두 개발자이고, 무언가를 만드는 일이 얼마나 어려운지 압니다. 이 프로젝트는 돈이 아니라 좋아서 만드는 것입니다. 도움이 되었다면 버블티 한 잔 값의 후원을 부탁드립니다. 금액은 상관없습니다. 지금은 어렵다면 GitHub에서 Star를 눌러주시는 것만으로도 저에게는 똑같이 소중합니다.

사용해 주시는 모든 분, 후원해 주시는 모든 분, 그리고 Star를 남겨 주시는 모든 분께 감사드립니다.`,
      fr: `Nous sommes tous des développeurs et nous savons combien il est difficile de construire quelque chose. Ce projet est fait par passion, pas pour l'argent. S'il vous a aidé, vous pouvez m'offrir un bubble tea, quel qu'en soit le montant. Si ce n'est pas possible pour le moment, une Star sur GitHub compte tout autant pour moi.

Merci à toutes les personnes qui l'utilisent, qui le soutiennent, et à toutes celles et ceux qui laissent une Star.`,
      es: `Todos somos desarrolladores y sabemos lo difícil que es construir algo. Este proyecto está hecho por amor, no por dinero. Si te ha ayudado, puedes invitarme a un bubble tea, con cualquier importe. Si ahora no es posible, una Star en GitHub vale lo mismo para mí.

Gracias a todas las personas que lo usan, que lo apoyan, y a quienes dejan una Star.`,
      'pt-BR': `Todos nós somos desenvolvedores e sabemos como é difícil construir algo. Este projeto é feito por amor, não por dinheiro. Se ele te ajudou, você pode me pagar um bubble tea, com qualquer valor. Se agora não for possível, uma Star no GitHub vale o mesmo para mim.

Obrigado a todas as pessoas que o usam, que o apoiam, e a quem deixa uma Star.`,
      ru: `Мы все разработчики и знаем, как непросто что-то создавать. Этот проект делается по любви, а не ради денег. Если он вам помог, вы можете угостить меня бабл-ти — сумма не важна. Если сейчас это невозможно, звезда на GitHub для меня значит не меньше.

Спасибо всем, кто пользуется проектом, кто его поддерживает, и всем, кто оставляет звезду.`,
      hi: `हम सब डेवलपर्स हैं और जानते हैं कि कुछ बनाना कितना मुश्किल होता है। यह प्रोजेक्ट पैसे के लिए नहीं, बल्कि पसंद से बनाया जा रहा है। अगर इससे आपको मदद मिली है, तो आप मुझे एक बबल टी के लिए सहयोग कर सकते हैं — राशि कोई भी हो। अगर अभी संभव न हो, तो GitHub पर एक Star मेरे लिए उतना ही मायने रखता है।

इसका इस्तेमाल करने वाले हर व्यक्ति, सहयोग करने वाले हर व्यक्ति, और Star छोड़ने वाले हर व्यक्ति को धन्यवाद।`,
    },
    actions: [
      { kind: 'support', label: SUPPORT_LABEL },
      {
        kind: 'external',
        url: 'https://github.com/SenjuObito/opencode-vscode-plugin',
        label: STAR_LABEL,
      },
    ],
    priority: 100,
  },
];

const SEEN_ANNOUNCEMENTS_KEY = 'opencode.announcements.seenIds';
const LAST_SEEN_VERSION_KEY = 'opencode.changelog.lastSeenVersion';
/** Cap so the seen-id list cannot grow without bound across releases. */
const MAX_SEEN_IDS = 200;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage may be unavailable (private mode / disabled): the feature still
    // works for this session, it just cannot remember the dismissal.
  }
}

/** Local calendar date as `YYYY-MM-DD`, used for the inclusive bounds. */
function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Announcements active on `today`, ordered by priority (descending) while
 * preserving the configured order for ties.
 */
export function getActiveAnnouncements(
  announcements: AnnouncementEntry[] = ANNOUNCEMENTS,
  today: Date = new Date(),
): AnnouncementEntry[] {
  const day = toLocalDateString(today);
  return [...announcements]
    .filter((entry) => {
      if (entry.startDate && day < entry.startDate) return false;
      if (entry.endDate && day > entry.endDate) return false;
      return true;
    })
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

/** Ids the user has already dismissed. */
export function getSeenAnnouncementIds(): string[] {
  const raw = readStorage(SEEN_ANNOUNCEMENTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

/** Record announcement ids as seen, keeping the most recent ids only. */
export function markAnnouncementsSeen(ids: string[]): void {
  if (ids.length === 0) return;
  const merged: string[] = [];
  const push = (id: string) => {
    if (id && !merged.includes(id)) merged.push(id);
  };
  ids.forEach(push);
  getSeenAnnouncementIds().forEach(push);
  writeStorage(SEEN_ANNOUNCEMENTS_KEY, JSON.stringify(merged.slice(-MAX_SEEN_IDS)));
}

/** Active announcements whose id is not in the seen list. */
export function getUnseenAnnouncements(
  announcements: AnnouncementEntry[] = ANNOUNCEMENTS,
  today: Date = new Date(),
): AnnouncementEntry[] {
  const seen = new Set(getSeenAnnouncementIds());
  return getActiveAnnouncements(announcements, today).filter((entry) => !seen.has(entry.id));
}

export function hasUnreadAnnouncements(today: Date = new Date()): boolean {
  return getUnseenAnnouncements(ANNOUNCEMENTS, today).length > 0;
}

export function getLastSeenChangelogVersion(): string | null {
  return readStorage(LAST_SEEN_VERSION_KEY);
}

/**
 * The dialog opens on startup when the build version changed or when an
 * announcement the user has not dismissed is active.
 */
export function shouldAutoOpenChangelog(
  currentVersion: string,
  today: Date = new Date(),
): boolean {
  if (getLastSeenChangelogVersion() !== currentVersion) return true;
  return hasUnreadAnnouncements(today);
}

/**
 * Record the version whose notes were read and dismiss the given announcements.
 * Call this when the dialog closes.
 */
export function markChangelogSeen(currentVersion: string, announcementIds: string[] = []): void {
  writeStorage(LAST_SEEN_VERSION_KEY, currentVersion);
  markAnnouncementsSeen(announcementIds);
}

/** Test/build helper: forget both the version and the announcement dismissals. */
export function resetChangelogState(): void {
  try {
    window.localStorage.removeItem(LAST_SEEN_VERSION_KEY);
    window.localStorage.removeItem(SEEN_ANNOUNCEMENTS_KEY);
  } catch {
    // ignore
  }
}
