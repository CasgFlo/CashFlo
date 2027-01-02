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
    if (!email || !password) { show("error", "Wpisz e-mail i hasło."); return; }
    if (!form.confirm.checked) { show("error", "Zaznacz, że rozumiesz, że tego nie da się cofnąć."); return; }

    button.disabled = true;
    button.textContent = "Usuwam…";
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
        button.textContent = "Konto usunięte";
        show("ok", "Gotowe. Konto i wszystkie dane zostały usunięte. Aplikację możesz po prostu odinstalować.");
      })
      .catch(function (error) {
        button.disabled = false;
        button.textContent = "Usuń konto na zawsze";
        if (error.message === "limit") show("error", "Za dużo prób. Spróbuj ponownie za kilkanaście minut.");
        else if (error.message === "credentials") show("error", "Nieprawidłowy e-mail lub hasło.");
        else if (error.message === "subscription") show("error", "Nie udało się anulować subskrypcji Pro, więc konto zostało bez zmian. Spróbuj za chwilę albo napisz na cashflo2026@gmail.com.");
        else show("error", "Nie udało się połączyć z serwerem. Spróbuj za chwilę albo napisz na cashflo2026@gmail.com.");
      });
  });
})();
