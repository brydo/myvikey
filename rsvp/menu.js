export const MENU_MAX_COURSES = 8;
export const MENU_MAX_OPTIONS = 12;
const NAME_MAX = 60;

// Accepts [{ course, options: [] }]; returns a clean copy, or null if invalid.
export function normalizeMenu(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MENU_MAX_COURSES) return null;
  const menu = [];
  const seen = new Set();
  for (const item of value) {
    if (!item || typeof item !== 'object' || typeof item.course !== 'string' || !Array.isArray(item.options)) return null;
    const course = item.course.trim();
    if (!course || course.length > NAME_MAX || seen.has(course.toLowerCase())) return null;
    seen.add(course.toLowerCase());
    if (item.options.length > MENU_MAX_OPTIONS) return null;
    const options = [];
    for (const option of item.options) {
      if (typeof option !== 'string') return null;
      const text = option.trim();
      if (!text || text.length > NAME_MAX || options.includes(text)) return null;
      options.push(text);
    }
    if (options.length < 1) return null;
    menu.push({ course, options });
  }
  return menu;
}

// One course per line: "Starter: Soup | Pâté | Salad"
export function parseMenuText(text) {
  const lines = String(text || '').split('\n').map(line => line.trim()).filter(Boolean);
  const raw = lines.map(line => {
    const split = line.indexOf(':');
    return {
      course: split < 0 ? line : line.slice(0, split),
      options: split < 0 ? [] : line.slice(split + 1).split('|').map(option => option.trim()).filter(Boolean)
    };
  });
  return normalizeMenu(raw);
}

export function menuToText(menu) {
  return (menu || []).map(item => item.course + ': ' + item.options.join(' | ')).join('\n');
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
    if (!course.options.includes(choice)) return null;
    result.push({ course: course.course, choice });
  }
  if (choices.some(choice => !choice || !menu.some(course => course.course === choice.course))) return null;
  return result;
}

export function choicesText(menu) {
  return (menu || []).map(item => item.course + ': ' + item.choice).join('; ');
}
