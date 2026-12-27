/**
 * The choices in the time zone dropdown (#313), from the list built into the
 * browser, so there's no list here to keep up to date.
 */

export type TimeZoneOption = { value: string; label: string }
export type TimeZoneGroup = { region: string; options: TimeZoneOption[] }

/** The part before the slash in a name like "America/Los_Angeles", in plainer words. */
const REGION_NAMES: Record<string, string> = {
  America: 'Americas',
  Atlantic: 'Atlantic Ocean',
  Indian: 'Indian Ocean',
  Pacific: 'Pacific Ocean',
}

/** "America/Los_Angeles" → "Pacific Time (Los Angeles)". */
export function timeZoneLabel(value: string): string {
  // "America/Indiana/Knox" → "Knox, Indiana"
  const place = value.split('/').slice(1).reverse().join(', ').replace(/_/g, ' ') || value
  const name = new Intl.DateTimeFormat('en-US', { timeZone: value, timeZoneName: 'longGeneric' })
    .formatToParts(new Date())
    .find(part => part.type === 'timeZoneName')?.value
  return name ? `${name} (${place})` : place
}

/**
 * Every time zone, grouped by region and sorted by label. `current` is added if
 * the browser doesn't list it, because browsers don't all use the same names
 * (Asia/Calcutta and Asia/Kolkata), and a saved choice has to stay visible.
 */
export function timeZoneGroups(current: string | null): TimeZoneGroup[] {
  const values = new Set(Intl.supportedValuesOf('timeZone'))
  if (current) values.add(current)

  const groups = new Map<string, TimeZoneOption[]>()
  for (const value of values) {
    const prefix = value.includes('/') ? value.split('/')[0] : 'Other'
    const region = REGION_NAMES[prefix] ?? prefix
    let label = value
    try {
      label = timeZoneLabel(value)
    } catch {
      // Saved from a browser that knows a zone this one doesn't.
    }
    groups.set(region, [...(groups.get(region) ?? []), { value, label }])
  }
  return [...groups]
    .map(([region, options]) => ({ region, options: options.sort((a, b) => a.label.localeCompare(b.label)) }))
    .sort((a, b) => a.region.localeCompare(b.region))
}

/**
 * The browser's own time zone, or null when it doesn't say. Some privacy
 * settings report plain UTC whatever the person's zone is, so UTC counts as not
 * saying.
 */
export function browserTimeZone(): string | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return zone && zone.includes('/') && !zone.startsWith('Etc/') ? zone : null
}
