# Lista przed publikacją

## Nowa strona (tryb przedpremierowy)

- [ ] Właściciel akceptuje wygląd i teksty.
- [ ] Zmiany w polityce prywatności i regulaminie są przeczytane i zaakceptowane.
- [ ] Opis strony zgadza się z wydaną aplikacją: kwota na dziś, Asystent i 10 dni Pro są na gałęzi `odswiezenie`, a nie w `main`. `python3 site/tests/asystent.py` przechodzi.
- [ ] Testy z `LANDING_PAGE.md` przechodzą.
- [ ] Po wdrożeniu: strona główna, `/poradnik`, `/prywatnosc`, `/privacy`, `/usun-konto` i pobieranie szablonu Excel działają na telefonie.
- [ ] Jeden własny zapis w formularzu sprawdzony i usunięty z listy.

## Przejście na tryb `live`

- [ ] Aplikacja jest publicznie dostępna w sklepie i kupno testowe działa.
- [ ] W `site/config.json`: `APP_STATUS: "live"` oraz `GOOGLE_PLAY_URL` i/lub `APP_STORE_URL`.
- [ ] `pip install segno` (kod QR), potem `python3 site/build.py`.
- [ ] Okres próbny działa u użytkowników: `TRIAL_CONFIRMED: true`. W sklepach **nie** ustawiono drugiego.
- [ ] Przyciski można zamienić na oficjalne znaczki sklepów (pliki i zasady są u Apple i Google).
- [ ] `/pobierz` sprawdzone na iPhonie i Androidzie, kod QR zeskanowany.
- [ ] Wiadomość do osób z listy wysłana, potem dane z listy usunięte zgodnie z obietnicą.

## Cennik

- [ ] Ceny takie same jak w sklepach wpisane w `MONTHLY_PRICE` i `YEARLY_PRICE`, potem `PRICING_ENABLED: true`.
