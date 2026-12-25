/** Where links in messages point: the web app, not this API. */
export const webOrigin = () => {
  if (process.env.WEB_URL) return process.env.WEB_URL.replace(/\/+$/, "");
  try {
    if (process.env.MAIL_RELAY_URL) return new URL(process.env.MAIL_RELAY_URL).origin;
  } catch {
    // Falls through to the public address.
  }
  return "https://avadhi.bearerop.in";
};
