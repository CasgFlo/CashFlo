(function () {
  var API = "https://api-production-affb.up.railway.app/api";
  var form = document.getElementById("delete-form");
  var msg = document.getElementById("form-msg");
  var button = document.getElementById("submit");

  function show(kind, text) {
    msg.className = "msg " + kind;
    msg.textContent = text;
    msg.hidden = false;
  }

  function post(path, body, token) {
    var headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    return fetch(API + path, { method: "POST", headers: headers, body: JSON.stringify(body) });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var email = form.email.value.trim();
    var password = form.password.value;
    if (!email || !password) { show("error", "Enter your e-mail and password."); return; }
    if (!form.confirm.checked) { show("error", "Tick the box to confirm you understand this can't be undone."); return; }

    button.disabled = true;
    button.textContent = "Deleting…";
    msg.hidden = true;

    post("/auth/login", { email: email, password: password })
      .then(function (res) {
        if (res.status === 401 || res.status === 422) throw new Error("credentials");
        if (res.status === 429) throw new Error("limit");
        if (!res.ok) throw new Error("server");
        return res.json();
      })
      .then(function (data) {
        return post("/auth/delete-account", { password: password }, data.access_token);
      })
      .then(function (res) {
        if (res.status === 403) throw new Error("credentials");
        if (res.status === 502) throw new Error("subscription");
        if (res.status === 429) throw new Error("limit");
        if (!res.ok) throw new Error("server");
        form.reset();
        form.querySelectorAll("input, button").forEach(function (el) { el.disabled = true; });
        button.textContent = "Account deleted";
        show("ok", "Done. Your account and all data have been deleted. You can simply uninstall the app.");
      })
      .catch(function (error) {
        button.disabled = false;
        button.textContent = "Delete account forever";
        if (error.message === "limit") show("error", "Too many attempts. Try again in about 15 minutes.");
        else if (error.message === "credentials") show("error", "Wrong e-mail or password.");
        else if (error.message === "subscription") show("error", "Couldn't cancel the Pro subscription, so the account was not changed. Try again in a moment or write to cashflo2026@gmail.com.");
        else show("error", "Couldn't connect to the server. Try again in a moment or write to cashflo2026@gmail.com.");
      });
  });
})();
