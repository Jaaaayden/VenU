// Adds guest sign-in i18n keys to all non-English locale files.
// Run with: node scripts/add-guest-i18n.mjs
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const root = process.cwd();

const onboardingKeys = {
  ar: '"continueAsGuest": "متابعة كضيف"',
  es: '"continueAsGuest": "Continuar como invitado"',
  fa: '"continueAsGuest": "ادامه به عنوان مهمان"',
  fr: '"continueAsGuest": "Continuer en tant qu\'invité"',
  hy: '"continueAsGuest": "Շարունակել որպես հյուր"',
  ja: '"continueAsGuest": "ゲストとして続ける"',
  ko: '"continueAsGuest": "게스트로 계속"',
  pt: '"continueAsGuest": "Continuar como convidado"',
  ru: '"continueAsGuest": "Продолжить как гость"',
  tl: '"continueAsGuest": "Magpatuloy bilang Bisita"',
  vi: '"continueAsGuest": "Tiếp tục với tư cách khách"',
  zh: '"continueAsGuest": "以访客身份继续"',
};

const profileKeys = {
  ar:  ['"guest": "ضيف"', '"guestNote": "أنت تتصفح كضيف. معلوماتك مخزنة على هذا الجهاز فقط."'],
  es:  ['"guest": "Invitado"', '"guestNote": "Estás navegando como invitado. Tu información se guarda solo en este dispositivo."'],
  fa:  ['"guest": "مهمان"', '"guestNote": "شما به عنوان مهمان در حال مرور هستید. اطلاعات شما فقط روی این دستگاه ذخیره می‌شود."'],
  fr:  ['"guest": "Invité"', '"guestNote": "Vous naviguez en tant qu\'invité. Vos informations sont stockées uniquement sur cet appareil."'],
  hy:  ['"guest": "Հյուր"', '"guestNote": "Դուք դիտում եք որպես հյուր։ Ձեր տեղեկությունները պահված են միայն այս սարքում։"'],
  ja:  ['"guest": "ゲスト"', '"guestNote": "ゲストとして閲覧しています。情報はこのデバイスのみに保存されます。"'],
  ko:  ['"guest": "게스트"', '"guestNote": "게스트로 탐색 중입니다. 정보는 이 기기에만 저장됩니다."'],
  pt:  ['"guest": "Convidado"', '"guestNote": "Você está navegando como convidado. Suas informações são armazenadas apenas neste dispositivo."'],
  ru:  ['"guest": "Гость"', '"guestNote": "Вы просматриваете как гость. Ваши данные хранятся только на этом устройстве."'],
  tl:  ['"guest": "Bisita"', '"guestNote": "Nagba-browse ka bilang bisita. Ang iyong impormasyon ay naka-store lamang sa device na ito."'],
  vi:  ['"guest": "Khách"', '"guestNote": "Bạn đang duyệt với tư cách khách. Thông tin của bạn chỉ được lưu trên thiết bị này."'],
  zh:  ['"guest": "访客"', '"guestNote": "您正以访客身份浏览。您的信息仅存储在本设备上。"'],
};

for (const lang of Object.keys(onboardingKeys)) {
  // --- onboarding.json: add continueAsGuest after languageTitle ---
  const onbPath = join(root, 'src/i18n/locales', lang, 'onboarding.json');
  let onb = readFileSync(onbPath, 'utf8');
  if (!onb.includes('continueAsGuest')) {
    // Find the languageTitle entry and append after it (before the closing brace of welcome)
    onb = onb.replace(
      /("languageTitle"\s*:\s*"[^"]*")/,
      `$1,\n    ${onboardingKeys[lang]}`
    );
    writeFileSync(onbPath, onb, 'utf8');
    console.log(`✓ ${lang}/onboarding.json`);
  }

  // --- profile.json: add guest + guestNote after deleteData ---
  const profPath = join(root, 'src/i18n/locales', lang, 'profile.json');
  let prof = readFileSync(profPath, 'utf8');
  if (!prof.includes('"guest"')) {
    const [guestKey, guestNoteKey] = profileKeys[lang];
    prof = prof.replace(
      /("deleteData"\s*:\s*"[^"]*")/,
      `$1,\n    ${guestKey},\n    ${guestNoteKey}`
    );
    writeFileSync(profPath, prof, 'utf8');
    console.log(`✓ ${lang}/profile.json`);
  }
}
console.log('All done.');
