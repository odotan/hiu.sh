/* Numbers for people to read, in the way of the language that's showing (lang/lang.js). In English they stay as
   plain as they were: no commas. num(3.14159, 1) has one digit after the point. */
const num = (n, after) => LANG.now === 'en' ? (after === undefined ? String(n) : n.toFixed(after))
  : n.toLocaleString(LANG.local, after === undefined ? {} : { minimumFractionDigits: after, maximumFractionDigits: after });
