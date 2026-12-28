import {
  GeocodedLocation,
  NewsPost,
  StrikeOutcome,
  TargetLocation,
  WeaponSpec,
} from '../types.js';

interface GenerateNewsInput {
  outcome: StrikeOutcome;
  geocoded: GeocodedLocation;
  target: TargetLocation;
  weapon: WeaponSpec;
  missionId: string;
}

function pick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(Math.floor(seed)) % arr.length];
}

function locationPhrase(geo: GeocodedLocation): string {
  const parts: string[] = [];
  if (geo.road) parts.push(geo.road);
  if (geo.district && geo.district !== geo.city) parts.push(geo.district);
  if (geo.city) parts.push(geo.city);
  return parts.length > 0 ? parts.join(', ') : geo.displayName;
}

function randomViews(base: number): string {
  const val = base + Math.floor(Math.random() * 1400);
  if (val >= 1000) return `${(val / 1000).toFixed(1)}K`;
  return String(val);
}

/**
 * Generates realistic, staggered OSINT and civilian messenger channel posts
 * reflecting Fog of War without revealing exact target coordinates.
 */
export async function generateOsintFeed(input: GenerateNewsInput): Promise<NewsPost[]> {
  const { outcome, geocoded, target, weapon, missionId } = input;
  const seed = missionId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const place = locationPhrase(geocoded);
  const city = geocoded.city || 'регион';
  const weaponHint =
    weapon.id === 'fpv'
      ? 'малоразмерного ударного БПЛА / барражирующего боеприпаса'
      : 'высокоточной крылатой ракеты';

  const isWaterImpact = geocoded.objectType === 'акватория';
  const posts: NewsPost[] = [];

  if (outcome === 'HIT') {
    posts.push({
      id: `${missionId}-p1`,
      channelId: 'ch_civ_local',
      channelName: `Подслушано ${city}`,
      channelHandle: `@overheard_${city.toLowerCase().replace(/[^a-zа-я0-9]/gi, '').slice(0, 10) || 'region'}`,
      channelCategory: 'civilian',
      avatarColor: '#3b82f6',
      avatarText: 'ПД',
      text: `⚡ Что-то мощно бахнуло со стороны промзоны/закрытого сектора (${geocoded.district || city})! Слышны сирены, в сторону объекта поехали пожарные и военная полиция. Над горизонтом поднимается густой чёрный дым.`,
      delaySeconds: 2,
      views: randomViews(2400),
      reactions: [
        { emoji: '😱', count: 142 },
        { emoji: '🔥', count: 68 },
      ],
      hasPhoto: true,
      photoStyle: 'phone_civilian',
      photoWatermark: `Подслушано ${city}`,
      photoCaption: `Кадр очевидца со стороны ${geocoded.district || city}`,
    });

    posts.push({
      id: `${missionId}-p2`,
      channelId: 'ch_osint_mon',
      channelName: 'OSINT Monitor // Сводка',
      channelHandle: '@osint_monitor_live',
      channelCategory: 'military',
      avatarColor: '#10b981',
      avatarText: 'OM',
      text: `🔴 СРОЧНО: Зафиксировано точное попадание ${weaponHint} по военному объекту (${target.categoryLabel.toLowerCase()}) в районе ${place}.\n\nПо данным мониторинга FIRMS и локальных источников, на территории объекта возник сильный пожар, слышны повторные хлопки (вероятна вторичная детонация). Подъездные дороги перекрыты.`,
      delaySeconds: 5,
      views: randomViews(11800),
      reactions: [
        { emoji: '🎯', count: 419 },
        { emoji: '🔥', count: 312 },
        { emoji: '👀', count: 185 },
      ],
      hasPhoto: true,
      photoStyle: weapon.id === 'fpv' ? 'osint_drone' : 'satellite_bda',
      photoWatermark: '@osint_monitor_live',
      photoCaption: 'Объективный контроль поражения (BDA)',
    });

    posts.push({
      id: `${missionId}-p3`,
      channelId: 'ch_sat_analysis',
      channelName: 'Спутник-Анализ • GEOINT',
      channelHandle: '@geoint_orbital',
      channelCategory: 'intel',
      avatarColor: '#06b6d4',
      avatarText: 'SA',
      text: `🛰 Предварительная оценка BDA: подтверждено поражение ключевой площадки объекта (${target.categoryLabel}). Тепловая аномалия высокой интенсивности в центре периметра, зафиксировано разрушение капитальных сооружений и техники. Объект выведен из строя.`,
      delaySeconds: 9,
      views: randomViews(7400),
      reactions: [
        { emoji: '📡', count: 204 },
        { emoji: '✅', count: 156 },
      ],
      hasPhoto: false,
    });
  } else if (outcome === 'NEAR_MISS') {
    posts.push({
      id: `${missionId}-p1`,
      channelId: 'ch_civ_local',
      channelName: `Местные ЧП • ${city}`,
      channelHandle: '@local_chp_alert',
      channelCategory: 'civilian',
      avatarColor: '#f59e0b',
      avatarText: 'ЧП',
      text: isWaterImpact
        ? `❗ Сильный взрыв на воде у берега (${place})! Поднялся огромный белый столб воды и пара, на набережной задрожали стёкла. Основной объект на берегу вроде бы цел.`
        : `❗ Сильный взрыв на окраине (${place}). В домах неподалёку задрожали стёкла, сработали сигнализации машин. Виден столб дыма возле периметра, но основной объект вроде бы цел.`,
      delaySeconds: 2,
      views: randomViews(3100),
      reactions: [
        { emoji: '😨', count: 118 },
        { emoji: '❓', count: 74 },
      ],
      hasPhoto: true,
      photoStyle: 'phone_civilian',
      photoWatermark: `Местные ЧП • ${city}`,
      photoCaption: isWaterImpact
        ? `Столб воды в акватории (${geocoded.district || city})`
        : `Дым на окраине (${geocoded.district || city})`,
    });

    posts.push({
      id: `${missionId}-p2`,
      channelId: 'ch_osint_mon',
      channelName: 'OSINT Monitor // Сводка',
      channelHandle: '@osint_monitor_live',
      channelCategory: 'military',
      avatarColor: '#10b981',
      avatarText: 'OM',
      text: `🟡 Противоречивые данные по прилёту в районе ${place}. Сообщается о взрыве ${weaponHint} в непосредственной близости от периметра военного объекта.\n\nПоражение ключевых узлов пока НЕ подтверждено — вероятны осколочные повреждения ограждения и вспомогательных построек.`,
      delaySeconds: 6,
      views: randomViews(8900),
      reactions: [
        { emoji: '🤔', count: 231 },
        { emoji: '👀', count: 164 },
      ],
      hasPhoto: true,
      photoStyle: 'satellite_bda',
      photoWatermark: '@osint_monitor_live',
      photoCaption: 'Оценка зоны взрыва: отклонение от центра объекта',
    });

    posts.push({
      id: `${missionId}-p3`,
      channelId: 'ch_sat_analysis',
      channelName: 'Спутник-Анализ • GEOINT',
      channelHandle: '@geoint_orbital',
      channelCategory: 'intel',
      avatarColor: '#06b6d4',
      avatarText: 'SA',
      text: `🛰 Короткий апдейт: фиксируем воронку и локальное задымление на внешнем контуре. Основные элементы объекта (${target.categoryLabel.toLowerCase()}) продолжают функционировать, требуется доразведка.`,
      delaySeconds: 9,
      views: randomViews(5100),
      reactions: [{ emoji: '📉', count: 88 }],
      hasPhoto: false,
    });
  } else if (outcome === 'MISS_CIVILIAN') {
    const panicVariants = [
      `🚨 УЖАС! Только что что-то со страшным грохотом прилетело прямо в районе ${place} (${geocoded.objectType})! В соседних домах выбило стёкла, всё в пыли и дыму, едут скорые и пожарные!`,
      `❗❗ ВЗРЫВ В ГОРОДЕ! Район: ${place}. Пострадала гражданская застройка (${geocoded.objectType}), горит крыша и припаркованные машины. Военных объектов здесь вообще нет!`,
    ];

    posts.push({
      id: `${missionId}-p1`,
      channelId: 'ch_civ_local',
      channelName: `Городской чат • ${city}`,
      channelHandle: '@city_chat_urgent',
      channelCategory: 'civilian',
      avatarColor: '#ef4444',
      avatarText: 'ЧП',
      text: pick(panicVariants, seed),
      delaySeconds: 2,
      views: randomViews(6200),
      reactions: [
        { emoji: '😱', count: 482 },
        { emoji: '💔', count: 310 },
        { emoji: '😡', count: 275 },
      ],
      hasPhoto: true,
      photoStyle: 'phone_civilian',
      photoWatermark: `ЧП ${city}`,
      photoCaption: `Последствия удара: ${place}`,
    });

    posts.push({
      id: `${missionId}-p2`,
      channelId: 'ch_civ_news',
      channelName: `Новости ${city} 24/7`,
      channelHandle: '@news_24_local',
      channelCategory: 'civilian',
      avatarColor: '#f97316',
      avatarText: '24',
      text: `Экстренные службы оцепили квартал в районе ${place}. По предварительной информации, удар пришёлся по объекту категории «${geocoded.objectType}». Идёт эвакуация жителей и тушение пожара.`,
      delaySeconds: 5,
      views: randomViews(9300),
      reactions: [
        { emoji: '🚒', count: 190 },
        { emoji: '💔', count: 245 },
      ],
      hasPhoto: false,
    });

    posts.push({
      id: `${missionId}-p3`,
      channelId: 'ch_osint_mon',
      channelName: 'OSINT Monitor // Сводка',
      channelHandle: '@osint_monitor_live',
      channelCategory: 'military',
      avatarColor: '#10b981',
      avatarText: 'OM',
      text: `⚠️ Инцидент с наведением: зафиксирован прилёт ${weaponHint} по гражданскому сектору (${place}, ${geocoded.country}). Военных целей в данном квадрате не обнаружено. Вероятна грубая ошибка целеуказания или работа РЭБ.`,
      delaySeconds: 9,
      views: randomViews(14200),
      reactions: [
        { emoji: '❌', count: 380 },
        { emoji: '😡', count: 290 },
      ],
      hasPhoto: true,
      photoStyle: 'satellite_bda',
      photoWatermark: '@osint_monitor_live',
      photoCaption: 'Геолокация места падения: гражданский квартал',
    });
  } else if (outcome === 'INTERCEPTED') {
    posts.push({
      id: `${missionId}-p1`,
      channelId: 'ch_civ_local',
      channelName: `Подслушано ${city}`,
      channelHandle: `@overheard_${city.toLowerCase().replace(/[^a-zа-я0-9]/gi, '').slice(0, 10) || 'region'}`,
      channelCategory: 'civilian',
      avatarColor: '#3b82f6',
      avatarText: 'ПД',
      text: `💥 Только что в небе над ${geocoded.district || city} сработала ПВО! Было видно два инверсионных следа снизу вверх и громкий хлопок в воздухе — в небе белое облачко разрыва, на землю падают мелкие обломки.`,
      delaySeconds: 2,
      views: randomViews(4300),
      reactions: [
        { emoji: '🛡️', count: 215 },
        { emoji: '😱', count: 94 },
      ],
      hasPhoto: true,
      photoStyle: 'phone_civilian',
      photoWatermark: `Подслушано ${city}`,
      photoCaption: `След работы ПВО в небе над ${geocoded.district || city}`,
    });

    posts.push({
      id: `${missionId}-p2`,
      channelId: 'ch_osint_mon',
      channelName: 'OSINT Monitor // Сводка',
      channelHandle: '@osint_monitor_live',
      channelCategory: 'military',
      avatarColor: '#10b981',
      avatarText: 'OM',
      text: `🛡️ ПЕРЕХВАТ ПВО: Расчёты объектовой ПВО в районе ${place} перехватили воздушную цель (${weaponHint}) на подлёте.\n\nПо предварительным данным, боеприпас уничтожен в воздухе, военный объект не пострадал. Рекомендуется низковысотный профиль захода или повторный удар с другого курса.`,
      delaySeconds: 5,
      views: randomViews(10400),
      reactions: [
        { emoji: '🛡️', count: 312 },
        { emoji: '👀', count: 147 },
      ],
      hasPhoto: true,
      photoStyle: 'satellite_bda',
      photoWatermark: '@osint_monitor_live',
      photoCaption: 'Фиксация воздушного подрыва (перехват ЗРК)',
    });

    posts.push({
      id: `${missionId}-p3`,
      channelId: 'ch_sat_analysis',
      channelName: 'Спутник-Анализ • GEOINT',
      channelHandle: '@geoint_orbital',
      channelCategory: 'intel',
      avatarColor: '#06b6d4',
      avatarText: 'SA',
      text: `🛰 BDA-контроль: на земле в секторе цели тепловых очагов и воронок не зафиксировано. Подтверждена активная работа объектовой ПВО, цель остаётся боеспособной.`,
      delaySeconds: 9,
      views: randomViews(5800),
      reactions: [{ emoji: '📡', count: 118 }],
      hasPhoto: false,
    });
  } else {
    // MISS_EMPTY
    if (isWaterImpact) {
      posts.push({
        id: `${missionId}-p1`,
        channelId: 'ch_osint_mon',
        channelName: 'OSINT Monitor // Сводка',
        channelHandle: '@osint_monitor_live',
        channelCategory: 'military',
        avatarColor: '#10b981',
        avatarText: 'OM',
        text: `⚪ Зафиксирован промах / падение боеприпаса в акваторию (${place}, ${geocoded.country}). На воде зафиксирован мощный столб воды и пены, поражения кораблей и береговой инфраструктуры не выявлено.`,
        delaySeconds: 3,
        views: randomViews(4600),
        reactions: [
          { emoji: '🌊', count: 138 },
          { emoji: '👀', count: 79 },
        ],
        hasPhoto: true,
        photoStyle: 'satellite_bda',
        photoWatermark: '@osint_monitor_live',
        photoCaption: `Взрыв на воде и волны в акватории (${geocoded.district || city})`,
      });

      posts.push({
        id: `${missionId}-p2`,
        channelId: 'ch_civ_local',
        channelName: `Подслушано ${city}`,
        channelHandle: '@region_talk_live',
        channelCategory: 'civilian',
        avatarColor: '#3b82f6',
        avatarText: 'ПД',
        text: `Кто-нибудь видел огромный столб воды у берега со стороны ${geocoded.district || city}? Грохнуло прямо по воде, поднялась белая стена брызг и пара, на берегу разрушений нет.`,
        delaySeconds: 6,
        views: randomViews(2700),
        reactions: [
          { emoji: '🌊', count: 84 },
          { emoji: '😱', count: 47 },
        ],
        hasPhoto: true,
        photoStyle: 'phone_civilian',
        photoWatermark: `Подслушано ${city}`,
        photoCaption: `Столб воды у берега (${geocoded.district || city})`,
      });
    } else {
      posts.push({
        id: `${missionId}-p1`,
        channelId: 'ch_osint_mon',
        channelName: 'OSINT Monitor // Сводка',
        channelHandle: '@osint_monitor_live',
        channelCategory: 'military',
        avatarColor: '#10b981',
        avatarText: 'OM',
        text: `⚪ Зафиксирован промах / падение боеприпаса в незаселённой местности (${geocoded.objectType}) в районе ${place} (${geocoded.country}). Значимых объектов и военной техники в точке падения не выявлено.`,
        delaySeconds: 3,
        views: randomViews(4100),
        reactions: [
          { emoji: '🤷', count: 112 },
          { emoji: '👀', count: 64 },
        ],
        hasPhoto: true,
        photoStyle: 'satellite_bda',
        photoWatermark: '@osint_monitor_live',
        photoCaption: `Воронка на открытой местности (${geocoded.district || city})`,
      });

      posts.push({
        id: `${missionId}-p2`,
        channelId: 'ch_civ_local',
        channelName: `Подслушано ${city}`,
        channelHandle: '@region_talk_live',
        channelCategory: 'civilian',
        avatarColor: '#3b82f6',
        avatarText: 'ПД',
        text: `Кто-нибудь слышал глухой хлопок далеко за городом в стороне ${geocoded.district || city}? Вроде в поле что-то упало, дымок небольшой и тишина. Разрушений нет.`,
        delaySeconds: 7,
        views: randomViews(1900),
        reactions: [{ emoji: '❓', count: 53 }],
        hasPhoto: false,
      });
    }
  }

  // Optional LLM flavor post if OPENAI_API_KEY or GEMINI_API_KEY is configured
  const llmSummary = await tryOptionalLlmPost(input, place);
  if (llmSummary) {
    posts.push({
      id: `${missionId}-p-llm`,
      channelId: 'ch_sat_analysis',
      channelName: 'Спутник-Анализ • GEOINT',
      channelHandle: '@geoint_orbital',
      channelCategory: 'intel',
      avatarColor: '#06b6d4',
      avatarText: 'SA',
      text: llmSummary,
      delaySeconds: 11,
      views: randomViews(6800),
      reactions: [{ emoji: '🛰', count: 145 }],
      hasPhoto: false,
    });
  }

  return posts;
}

async function tryOptionalLlmPost(
  input: GenerateNewsInput,
  place: string
): Promise<string | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!openaiKey && !geminiKey) return null;

  const prompt = `Напиши короткий (2-3 предложения) реалистичный пост на русском языке для телеграм-канала OSINT-аналитики о только что произошедшем ударе.
Исход: ${input.outcome}.
Местность: ${place} (${input.geocoded.objectType}).
Оружие: ${input.weapon.name}.
НЕ называй точные координаты и НЕ пиши слово "игрок" или "миссия". Стиль: сухой военный OSINT.`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 140,
          temperature: 0.7,
        }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        return data.choices?.[0]?.message?.content?.trim() || null;
      }
    } else if (geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        }
      );
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
      }
    }
  } catch {
    // Graceful fallback to template-only posts
  }
  return null;
}
