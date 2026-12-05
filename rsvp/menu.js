export const MENU_MAX_COURSES = 8;
export const MENU_MAX_OPTIONS = 12;
export const MENU_MAX_COURSE_LENGTH = 120;
export const MENU_MAX_OPTION_LENGTH = 1000;
// Every course also offers this, so a guest can skip a course without being blocked.
export const NO_CHOICE = 'No thanks';

// Accepts [{ course, options: [] }]; returns a clean copy, or null if invalid.
export function normalizeMenu(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MENU_MAX_COURSES) return null;
  const menu = [];
  const seen = new Set();
  for (const item of value) {
    if (!item || typeof item !== 'object' || typeof item.course !== 'string' || !Array.isArray(item.options)) return null;
    const course = item.course.trim();
    if (!course || course.length > MENU_MAX_COURSE_LENGTH || seen.has(course.toLowerCase())) return null;
    seen.add(course.toLowerCase());
    if (item.options.length > MENU_MAX_OPTIONS) return null;
    const options = [];
    for (const option of item.options) {
      if (typeof option !== 'string') return null;
      const text = option.trim();
      if (!text || text.length > MENU_MAX_OPTION_LENGTH || options.includes(text) ||
          text.toLowerCase() === NO_CHOICE.toLowerCase()) return null;
      options.push(text);
    }
    if (options.length < 1) return null;
    menu.push({ course, options });
  }
  return menu;
}

// Validates a guest's choices against the host's menu; returns [{course, choice}] or null.
export function normalizeChoices(menu, choices, required) {
  if (!menu.length) return [];
  if (choices === undefined || choices === null) choices = [];
  if (!Array.isArray(choices) || choices.length > menu.length) return null;
  const result = [];
  for (const course of menu) {
    const found = choices.find(choice => choice && choice.course === course.course);
    const choice = found && typeof found.choice === 'string' ? found.choice : '';
    if (!choice) {
      if (required) return null;
      continue;
    }
    if (choice !== NO_CHOICE && !course.options.includes(choice)) return null;
    result.push({ course: course.course, choice });
  }
  if (choices.some(choice => !choice || !menu.some(course => course.course === choice.course))) return null;
  return result;
}

export function choicesText(menu) {
  return (menu || []).map(item => item.course + ': ' + item.choice).join('; ');
}

// Validates one menu per additional guest; returns [[{course, choice}]] or null.
export function normalizeGuestMenus(menu, guestMenus, guests, required) {
  if (!menu.length || guests === 0) return [];
  if (guestMenus === undefined || guestMenus === null) guestMenus = [];
  if (!Array.isArray(guestMenus) || guestMenus.length !== guests) return required ? null : [];
  const result = [];
  for (const choices of guestMenus) {
    const clean = normalizeChoices(menu, choices, required);
    if (!clean) return null;
    result.push(clean);
  }
  return result;
}

// Every plate a reply orders: the respondent's own, then each additional guest's.
export function allMenus(reply) {
  return [reply.menu || []].concat(reply.guestMenus || []);
}

// Cleans optional guest names to one string per additional guest; returns [] when none were given, or null if invalid.
export function normalizeGuestNames(names, guests) {
  if (names === undefined || names === null) return [];
  if (!Array.isArray(names) || names.length !== guests) return null;
  const clean = [];
  for (const name of names) {
    if (typeof name !== 'string' || name.trim().length > 100) return null;
    clean.push(name.trim());
  }
  return clean.some(Boolean) ? clean : [];
}

// "Sam - Starter: Soup; Main: Turkey | Guest 2 - ..." for a reply's additional guests.
export function guestsText(reply) {
  const count = Math.max((reply.guestNames || []).length, (reply.guestMenus || []).length);
  const parts = [];
  for (let index = 0; index < count; index++) {
    const name = (reply.guestNames || [])[index] || 'Guest ' + (index + 1);
    const meal = choicesText((reply.guestMenus || [])[index]);
    parts.push(meal ? name + ' - ' + meal : name);
  }
  return parts.join(' | ');
}
