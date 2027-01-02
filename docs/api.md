# KB Suite z terminala

Wystarczy dotychczasowy token z **Account → API tokens**. Podaj adres instalacji bez końcówki `/api/v1`. W Bash możesz wczytać token bez zapisywania wartości w historii poleceń.

```bash
export KB_URL=http://127.0.0.1:5173
read -rsp 'Token KB Suite ' KB_TOKEN
export KB_TOKEN
node scripts/kb.mjs me
```

`me` pokazuje konto oraz dostępne operacje. Klient sprawdza właściciela także przed zapisem. Opcjonalne `KB_USER_ID` przypina klienta do wybranego konta. Poza adresem lokalnym użyj HTTPS. Klient nie podąża za przekierowaniami.

Pełny kontrakt jest dostępny pod `GET /api/v1/openapi.json`. `GET /api/v1` wylicza operacje wraz ze skutkiem `read`, `write`, `send` albo `delete`. Ścieżki poniżej są względne wobec `/api/v1`. Każde żądanie dotyczące konta wymaga `Authorization: Bearer <token>`. Trasy UI mają osobną sesję w ciasteczku.

## Przenoszenie profilu

```bash
umask 077
node scripts/kb.mjs profile export > profil.yaml
node scripts/kb.mjs profile diff profil.yaml
node scripts/kb.mjs profile import profil.yaml
echo '{"minutes":50}' | node scripts/kb.mjs profile patch -
```

`diff` pokazuje konto docelowe, znormalizowany profil, zmienione i usuwane pola. `import` porównuje plik z bieżącą wersją na serwerze, zapisuje tylko zmiany i sprawdza wynik ponownym odczytem. Pliki YAML i JSON są obsługiwane przy imporcie całego profilu. `patch` przyjmuje częściowy JSON.

Przy pracy z kilkoma instalacjami można zapisać same adresy i nazwy zmiennych w `~/.config/kb-suite/instances.json` lub pod `$XDG_CONFIG_HOME/kb-suite/instances.json`.

```json
{
  "local": { "url": "http://127.0.0.1:5173", "tokenEnv": "KB_LOCAL_TOKEN" },
  "home": { "url": "https://kb.example.org", "tokenEnv": "KB_HOME_TOKEN" }
}
```

Po ustawieniu obu zmiennych w środowisku można użyć `node scripts/kb.mjs --instance local profile export > profil.yaml` i `node scripts/kb.mjs --instance home profile diff profil.yaml`. Wpis instalacji przyjmuje też opcjonalne `userId`.

| Operacja HTTP | Dane |
|---|---|
| `GET /wod-profile` | Zapisany profil i nagłówek `ETag`. Brak profilu zwraca `404 profile_missing`. |
| `GET /wod-profile/export` | YAML. Opcjonalne `?estimates=1&time_zone=Europe/Warsaw` dołącza estymaty z historii. |
| `POST /wod-profile/preview` | Jedno pole spośród `profile`, `yaml_source` i `patch`. Wynik zawiera `base_etag` i `profile`. |
| `PUT /wod-profile` | Profil jako obiekt JSON lub tekst `application/yaml`. Pierwszy zapis z `If-None-Match: *`. Przy zastępowaniu użyj `If-Match` z wersją celu. |
| `PATCH /wod-profile` | Zmieniane pola bez dodatkowego opakowania. Tablica zastępuje całą listę, `null` usuwa opcjonalną wartość. |

## Zbudowanie treningu i link do zegara

```bash
node scripts/kb.mjs wod preview - > wariant.json <<'JSON'
{
  "day": "2027-01-03",
  "time_zone": "Europe/Warsaw",
  "request": {
    "minutes": 45, "goal": "mixed", "focus": "oalc", "seed": 17,
    "rack": { "singles": [24], "pairs": [24], "equipment": ["band"] }
  },
  "include_phases": true
}
JSON
jq '{title,duration_s,blocks,unresolved_loads,warnings,reasoning}' wariant.json
```

Dostosuj datę i sprzęt do sesji. `jq` służy wyłącznie do obejrzenia wybranych pól. Bez `request` generator używa preferencji profilu. `profile` w żądaniu pozwala wypróbować inny profil bez zapisu. Przy braku zapisanego profilu generator korzysta z domyślnych ustawień. `GET /wod/catalog` podaje identyfikatory, dostępność ruchów i powody wykluczenia. `GET /wod/context?day=2027-01-03&time_zone=Europe/Warsaw` pokazuje dane uwzględnione przy programowaniu.

`wod preview` wywołuje `POST /wod/preview`. Zwraca arkusz, cele, ciężary, czas, uzasadnienie oraz dokładny `yaml_source`. Sprawdź `unresolved_loads` przed treningiem. Gotowość pliku do uruchomienia nie gwarantuje dobrania wszystkich ciężarów.

`wod plan` przesyła `yaml_source` i `basis` z podglądu do `POST /planned-workouts` wraz z `planned_for` w milisekundach od epoki Unix i nagłówkiem `Idempotency-Key`. Bez `--at` wybiera południe w podanej strefie. Przykład innej godziny to `--at 2027-01-03T18:30:00+01:00`. Wynik zawiera linki do Buildera, Timera i Big Picture. Do otwarcia linku potrzebne jest konto właściciela treningu. Token nie trafia do adresu.

Serwer sprawdza, czy od podglądu zmieniły się dane treningowe, pobliskie plany, profil, reguły lub YAML. Przy `409 stale_context` sprawdź `changed` i odśwież podgląd. Ręczne treningi nadal można zapisywać bez `basis`. `POST /workouts/preview` przyjmuje `yaml_source` zwykłego treningu. Pola `timer_ready` i `builder_editable` rozróżniają dostępność zegara oraz edytora bloków. `include_phases: true` zwraca fazy. `guided: true` rozpisuje poszczególne ćwiczenia rozgrzewki i mobility.

Aby zapisać ten wariant bez zmian, uruchom `node scripts/kb.mjs wod plan wariant.json`. Jeśli planujesz korektę, wykonaj ją przed zapisem. Dodanie treningu do planera zmienia kontekst kolejnych podglądów.

### Edycja wybranego wariantu

`POST /wod/alternatives` i `POST /wod/transform` przyjmują dzień, strefę, parametry sesji i jedno źródło spośród `sheet`, `planned_id`, `workout_id`, `completed_id` i `yaml_source`. Dla arkusza przekaż również `request` i `basis` z podglądu. Dla zapisanego źródła można podać `source_etag` z odczytu. W przypadku ukończonej sesji użyj wersji z `/wod`. Numery bloków i stacji zaczynają się od zera.

Przykład zmiany ciężaru pierwszej stacji OALC w powyższym wariancie po sprawdzeniu jej pozycji w `blocks`

```bash
jq '{
  day:.basis.day, time_zone:.basis.time_zone, sheet, request, basis,
  operations:[{
    op:"set_load", block:(.blocks[] | select(.role=="sport") | .index),
    station:0, expected_movement:"oalc", kg_per_bell:24
  }]
}' wariant.json | node scripts/kb.mjs wod transform - > korekta.json
node scripts/kb.mjs wod plan korekta.json
```

`alternatives` oczekuje pól `block` i `station`. `transform` wykonuje kolejno maksymalnie 24 operacje i zwraca nowy podgląd. Samo przekształcenie nie zmienia danych na koncie.

| `op` | Dodatkowe pola |
|---|---|
| `swap` | `block`, `station`, `expected_movement` i docelowy `movement` |
| `set_load` | `block`, `station`, `expected_movement` i `kg_per_bell` |
| `lock` | `block` oraz `locked` |
| `reroll` | `block` |
| `scale` | identyfikator `scale` z katalogu |
| `match_clock` | opcjonalne `choices` z podmianami według pozycji, np. `{"B.1":"oalc"}` |
| `omit_loads` | usuwa obciążenia z odblokowanego arkusza |

`keep_clock: true` chroni czasy i kolejność faz. Przy otwieraniu YAML i zapisanej sesji jest domyślnie włączone. `match_clock` stosuje sprzęt i możliwości użytkownika wykonującego operację. Sprawdź `changed_blocks` i `warnings`. Nowy wariant można zapisać osobno lub przez `PATCH /planned-workouts/{id}`. Wpisy powiązane z programem można przesuwać w kalendarzu. Zmienioną treść takiego treningu zapisz jako osobny wariant.

## Historia, korekty i tętno

`GET /completed-workouts?view=summary&time_zone=Europe/Warsaw&from=2027-01-01&to=2027-02-01` zwraca podsumowania za styczeń według dat wykonania. Początek zakresu jest wliczony, koniec wyłączony. Do kolejnego żądania dodaj `cursor` z `next_cursor`, zachowując filtry. `order=performed` daje pełne sesje w tej samej kolejności. Domyślna lista zachowuje sortowanie według czasu zapisu i `offset`.

1. Pobierz `GET /completed-workouts/{id}`. Pole `sets[].target` zawiera cel, np. 6 łącznie po 3 na stronę. `actual.reps` oznacza wynik łączny. `weight` jest sumą kilogramów, `kg_per_bell` ciężarem jednej kuli. Oryginał WOD-u pobierzesz z `/completed-workouts/{id}/wod`, o ile `has_wod` jest prawdziwe.
2. Wyślij `PATCH /completed-workouts/{id}` z `If-Match` i treścią `{"set_changes":[{"id":"ID_SERII","reps":5,"rpe":8,"quality":"breaks"}]}`. Pozostałe serie zachowają swoje identyfikatory i wartości. Przytrzymania można potwierdzić przez `performed`. Zmiana jakości lub potwierdzenia wymaga ustrukturyzowanego celu serii.
3. `GET /completed-workouts/{id}/similar` wyszukuje podobne wyniki. `POST /completed-workouts` przyjmuje również `wod_source` przy imporcie. Późniejsza edycja planu nie zmienia tego zapisu.

`GET /completed-workouts/{id}/hr` zwraca metadane. Dodaj `details=1&full=1` po wszystkie próbki. Plik pobierzesz z `/hr/file`, z opcjonalnym `?name=` z listy `files`. `POST /completed-workouts/{id}/hr` przyjmuje pole `file` formularza multipart z FIT, TCX lub ZIP. Domyślnie aktualizuje czas sesji według nagrania. `?sync_times=0` zachowuje czasy treningu. `GET /hr-interval-analysis` wyświetla zapisane analizy. Na `/completed-workouts/{id}/hr-interval-analysis` dostępne są odczyt i zapis `{"analysis":{…}}`.

### Przenoszenie historii

```bash
node scripts/kb.mjs --instance local history export historia.json
node scripts/kb.mjs --instance home history import historia.json
```

Archiwum zawiera wyniki, notatki, powiązane plany, treningi z biblioteki, oryginały WOD-ów, pliki tętna i zapisane analizy. Obejmuje tylko plany i pozycje biblioteki powiązane z wykonanymi sesjami. Profil, ustawienia i całe cykle programów są osobnymi zasobami. Przechowuj plik prywatnie. Eksport tworzy nowy plik z uprawnieniami `0600`.

Import odtwarza powiązania na koncie docelowym i pomija już przeniesione dane. Po przerwaniu uruchom go ponownie z tym samym plikiem. Kontroluj pola `missing`, `conflicts` i `links`. Rekordy zmienione na koncie docelowym nie są automatycznie nadpisywane. Po `429` odczekaj czas z nagłówka `Retry-After` przed wznowieniem.

## Pozostałe operacje

- `PATCH /settings` z `{"settings":{"timer":{"bigPictureLayout":"halves","bigPictureProgress":"sets"}}}` zmienia wyłącznie podane pola. Otwarta karta pobiera ustawienia przy odzyskaniu fokusu poza aktywnym treningiem i edycją preferencji. Przy sprzecznych zmianach można wybrać wersję. Klucz OpenAI pozostaje na urządzeniu.
- `POST /planned-workouts/{id}/share/preview` z `{"recipient":"login"}` pokazuje dokładną treść zaproszenia. Domyślnie pomija ciężary, notatki i tagi. Przejrzyj teksty w YAML. Żeby wysłać zaproszenie, powtórz dane pod `/share` z otrzymanym `preview_hash`, nagłówkiem `If-Match` równym `plan_etag` oraz `Idempotency-Key`. `GET /shared-workouts` zwraca odebrane, `?scope=sent` wysłane. Odbiorca może wysłać `PATCH /shared-workouts/{id}` z `{"action":"accept"}`, `reject` albo `seen` i wersją `etag` zaproszenia.
- `POST /program-runs/preview` przyjmuje ten sam `spec` co utworzenie programu. `POST /program-runs/{id}/generate` zapisuje treningi w planerze. `GET /program-runs/{id}/compare` zwraca inne przebiegi tego samego rodzaju.

## Zapis i ponowienia

Każdy `PATCH` wymaga `If-Match` z dokładną wartością `ETag`, łącznie z cudzysłowami. `428` oznacza brak warunku, `412` nieaktualną wersję. Pobierz aktualne dane przed ponowną edycją. Każde żądanie może zawierać `X-Expected-User-Id`. Przy niezgodności z kontem tokenu serwer zwraca `409`.

Operacje z `replay: true` w opisie API przyjmują `Idempotency-Key`. Przy ponowieniu wyślij tę samą treść i ten sam klucz. Przez 24 godziny otrzymasz wcześniejszy wynik. Zmiana danych przy tym samym kluczu zwróci `409`. Nagłówek jest wymagany przy tworzeniu wpisu z `basis` oraz wysyłaniu zaproszenia.

API obejmuje dane zapisane na serwerze. Niezapisane szkice, aktywna faza zegara i obraz z kamery pozostają w przeglądarce.
