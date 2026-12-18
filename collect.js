/* Where the site's answers go.
   One Google Form collects everything: results from The Minor Chord and The Major Chord,
   Clef Notes sign-ups, and enquiries. The Form's answers land in a Google Sheet.
   To move it to another Google account: make a copy of the Form in that account, publish it,
   and paste the new address below in place of this one. The field numbers stay the same in a copy. */
window.WT = {
  form: "https://docs.google.com/forms/d/e/1FAIpQLSdFEWSAQkRKFzQF_MqCSGEk_wjEdI9wZiHxZ8AUcfAgtvORJg/formResponse",
  fields: {
    tool: "entry.1385712334",
    result: "entry.135092232",
    answers: "entry.2033183593",
    email: "entry.1689021372",
    name: "entry.2072883308",
    organization: "entry.944515090",
    message: "entry.1040693172"
  },
  /* Sends one row. Resolves true when the row left the browser, false when it could not be sent. */
  send: function (data) {
    if (!this.form) return Promise.resolve(false);
    var body = new URLSearchParams();
    for (var k in this.fields) {
      if (this.fields[k] && data[k] != null && data[k] !== "") body.append(this.fields[k], String(data[k]));
    }
    try {
      return fetch(this.form, { method: "POST", mode: "no-cors", body: body })
        .then(function () { return true; })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  },
  isEmail: function (s) { return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(s || "").trim()); }
};
