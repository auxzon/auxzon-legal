/** The states and union territories by their GST code, which is also how a GSTIN begins. */
export const STATES: Record<string, string> = { "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh" };
export const RATE = 18;

const SIGNS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** The last character of a GSTIN is worked out from the others, which catches a mistyped one. It does not show that the number is registered. */
export function gstin(v: string) {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v) || !STATES[v.slice(0, 2)]) return false;
  const sum = [...v.slice(0, 14)].reduce((n, c, i) => { const x = SIGNS.indexOf(c) * (i % 2 ? 2 : 1); return n + Math.floor(x / 36) + (x % 36); }, 0);
  return SIGNS[(36 - (sum % 36)) % 36] === v[14];
}
