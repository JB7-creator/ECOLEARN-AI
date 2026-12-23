/** Africa/Nairobi display helpers. Backend AI quota days and reset times are
 *  computed in Africa/Nairobi (see docs/ai-layer plan D8); every reset/usage
 *  timestamp shown to users is rendered in that same timezone. */

export function formatNairobiDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return date.toLocaleString("en-KE", {
      timeZone: "Africa/Nairobi",
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}
