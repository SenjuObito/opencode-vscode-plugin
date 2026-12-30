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
    id: 'support-2026-12-v2',
    title: {
      zh: '一点心里话：如果它帮到了你',
      'zh-TW': '一點心裡話：如果它幫到了你',
      en: 'A quick note: if this plugin has helped you',
      ja: 'ひとこと：このプラグインが役に立ったなら',
      ko: '잠시만요: 이 플러그인이 도움이 되었다면',
      fr: 'Un petit mot : si ce plugin vous a aidé',
      es: 'Una nota breve: si este plugin te ha ayudado',
      'pt-BR': 'Um recado rápido: se este plugin te ajudou',
      ru: 'Короткая заметка: если плагин вам помог',
      hi: 'एक छोटी सी बात: अगर इस प्लगइन से मदद मिली हो',
    },
    content: {
      zh: `目前收到的打赏只有寥寥几位，**开发与持续维护的成本还远没有覆盖**。

作为个人开发者，我一直在业余时间推进更新和修复。如果 OpenCode Buddy 确实为你省下了时间：方便的话欢迎**赞赏一杯奶茶**（金额不限）；如果暂时不方便，也至少请到 GitHub 仓库点一个免费的 **Star**。

感谢每一位正在使用、反馈问题、赞赏或点亮 Star 的朋友。`,
      'zh-TW': `目前收到的贊助只有寥寥幾位，**開發與持續維護的成本還遠沒有覆蓋**。

作為個人開發者，我一直在業餘時間推進更新和修復。如果 OpenCode Buddy 確實為你省下了時間：方便的話歡迎**贊助一杯奶茶**（金額不限）；如果暫時不方便，也至少請到 GitHub 倉庫點一個免費的 **Star**。

感謝每一位正在使用、回報問題、贊助或點亮 Star 的朋友。`,
      en: `Only a handful of users have sponsored so far — **far from covering the ongoing development and maintenance costs**.

As an indie developer, I keep updating and fixing things in my spare time. If OpenCode Buddy has saved you time, please consider **buying me a bubble tea** (any amount helps); if not, leaving a **free Star on GitHub** means just as much.

Thank you to everyone who uses the plugin, reports issues, sponsors, or leaves a Star.`,
      ja: `これまでにいただいたご支援はごくわずかで、**開発・維持にかかるコストにはまだ遠く届いていません**。

個人開発者として空いた時間に更新と修正を続けています。もし OpenCode Buddy が時間の節約に役立っているなら、金額を問わず**ミルクティー一杯のご支援**をいただけると嬉しいです。今は難しい方も、GitHub での無料の **Star** をぜひお願いします。

ご利用、フィードバック、ご支援、そして Star をくださるすべての皆様に感謝します。`,
      ko: `지금까지 후원해 주신 분은 극소수로, **지속적인 개발 및 유지보수 비용을 아직 크게 밑돌고 있습니다**.

개인 개발자로서 남는 시간에 꾸준히 업데이트와 버그 수정을 이어가고 있습니다. OpenCode Buddy가 시간을 절약해 주었다면 **버블티 한 잔 값의 후원**(금액 무관)을 부탁드립니다. 지금은 어렵다면 GitHub에서 무료 **Star**라도 눌러주시면 큰 힘이 됩니다.

사용해 주시고, 피드백과 후원, Star를 남겨 주시는 모든 분께 감사드립니다.`,
      fr: `Seules quelques personnes ont soutenu le projet jusqu'ici — **loin de couvrir les coûts de développement et de maintenance**.

En tant que développeur indépendant, je maintiens ce plugin sur mon temps libre. Si OpenCode Buddy vous a fait gagner du temps, vous pouvez **m'offrir un bubble tea** (quel que soit le montant). Sinon, une **Star gratuite sur GitHub** compte tout autant.

Merci à toutes celles et ceux qui l'utilisent, signalent des bugs, soutiennent le projet ou laissent une Star.`,
      es: `Solo unas pocas personas han apoyado el proyecto hasta ahora — **lejos de cubrir los costos de desarrollo y mantenimiento**.

Como desarrollador independiente, lo mantengo en mi tiempo libre. Si OpenCode Buddy te ha ahorrado tiempo, puedes **invitarme a un bubble tea** (cualquier importe ayuda). Si ahora no es posible, una **Star gratuita en GitHub** vale muchísimo.

Gracias a quienes lo usan, reportan problemas, apoyan o dejan una Star.`,
      'pt-BR': `Apenas algumas pessoas apoiaram o projeto até agora — **longe de cobrir os custos de desenvolvimento e manutenção**.

Como desenvolvedor independente, mantenho o plugin no meu tempo livre. Se o OpenCode Buddy te economizou tempo, considere **me pagar um bubble tea** (qualquer valor ajuda). Se não puder agora, uma **Star gratuita no GitHub** também ajuda muito.

Obrigado a todos que usam, reportam problemas, apoiam ou deixam uma Star.`,
      ru: `Пока проект поддержали лишь единицы — этого **далеко не достаточно, чтобы покрыть расходы на разработку и поддержку**.

Я развиваю плагин в свободное время. Если OpenCode Buddy экономит вам время, вы можете **угостить меня бабл-ти** (сумма не важна). Если сейчас это неудобно, бесплатная **звезда на GitHub** тоже очень поможет.

Спасибо всем, кто пользуется плагином, сообщает об ошибках, поддерживает и ставит звёзды.`,
      hi: `अब तक केवल कुछ ही लोगों ने सहयोग किया है — यह **विकास और रखरखाव की लागत को कवर करने से अभी बहुत दूर है**।

एक स्वतंत्र डेवलपर के रूप में मैं अपने खाली समय में इसे लगातार अपडेट कर रहा हूँ। यदि OpenCode Buddy ने आपका समय बचाया है, तो **एक बबल टी का सहयोग** (राशि कोई भी हो) करें; यदि अभी संभव न हो, तो GitHub पर एक निःशुल्क **Star** अवश्य दें।

उपयोग करने, फीडबैक देने, सहयोग करने और Star देने वाले सभी साथियों को धन्यवाद।`,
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
