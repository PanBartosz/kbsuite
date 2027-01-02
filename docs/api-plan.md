# Rozszerzenie API KB Suite

Archiwalny plan i kryteria odbioru dla stanu początkowego z commita `e490ff9`. [Instrukcja API i klienta](api.md) opisuje zaimplementowane operacje. Ścieżki w planie mają prefiks `/api/v1`, chyba że podano pełną ścieżkę.

## Co ma dać jeden token

> Przenieś mój profil z pliku, uwzględnij ostatnie treningi i przygotuj mi na jutro GS z wyciskaniem. Mam do 45 minut, dwie 24 i gumę. Pokaż propozycję, a po zapisaniu daj link do Big Picture.

Pierwszy etap ma rozwiązać sam import. Drugi ma obsłużyć całą powyższą rozmowę. Agent może pracować przy zamkniętej przeglądarce. Użytkownik otwiera gotowy trening, gdy chce ćwiczyć. Przeglądanie, generowanie i sprawdzanie wariantów nie zmieniają profilu, historii ani planera.

| Zadanie | Jak sprawdzimy efekt |
|---|---|
| Przenieść profil między instalacjami | Przed zapisem widać różnice i konto docelowe. Ponowny eksport zgadza się ze znormalizowanym profilem. |
| Przygotować WOD albo zmienić jeden blok | Wynik zawiera ćwiczenia, cele, ciężary, czas i uzasadnienie. Zapisany YAML odpowiada dokładnie wybranemu wariantowi. |
| Sprawdzić „co dziś zrobiłem” | Po dacie treningu można pobrać wykonanie, pierwotny WOD, cele oraz odchylenia, nawet po późniejszej edycji planu. |
| Poprawić wynik lub preferencję | Zmiana liczby powtórzeń w jednej serii albo układu zegara zachowuje pozostałe pola. |
| Przygotować trening dla dwóch osób | Wspólny zegar, osobne ciężary i historia. Sam podgląd niczego nikomu nie wysyła. |

## Stan przed zmianami

W [trasach v1](../src/routes/api/v1/) jest 30 operacji HTTP pod 16 ścieżkami. Trzy operacje publiczne to opis API oraz dwa adresy OpenAPI. Pozostałe przyjmują token Bearer. [Opis architektury](../ARCHITECTURE.md) błędnie wymaga tokenu także do odczytu dokumentacji.

| Obszar | Stan obecny i luka |
|---|---|
| Konto, ustawienia | `GET /me`, `GET` i `PUT /settings`. Zapis zastępuje dokument. [Klient](../src/lib/stores/settings.ts) przy odczycie daje lokalnym wartościom pierwszeństwo. |
| Profil treningowy | [GET i PUT /api/wod-profile](../src/routes/api/wod-profile/+server.ts) używają ciasteczka i tabeli `wod_profiles` z numerem rewizji. Profil nie jest częścią ustawień. |
| Biblioteka i planer | `/workouts` i `/planned-workouts` obsługują listę, tworzenie, odczyt, edycję i usuwanie. Planer filtruje po `start` i `end`. Samo parsowanie YAML przy zapisie nie potwierdza, że trening da się wykonać. |
| Generator i timer | [Builder](../src/lib/wod/ui/Builder.svelte) składa dane w przeglądarce. Szkic, niezapisany import, jednorazowe uruchomienie i [aktywny trening](../src/lib/timer/lib/activeWorkout.ts) używają pamięci karty. |
| Historia | `/completed-workouts` obsługuje CRUD. Lista sortuje po dacie zapisu, pobiera serie osobno dla każdego treningu. Brakuje oryginalnego YAML z `completed_wods`, podobnych sesji i widoku danych do programowania. |
| Programy, HR, udostępnianie | Są przebiegi programów i generowanie wpisów w planerze, załączniki HR i odbudowa wykresów. Podgląd i porównanie programów, analizy interwałów oraz zaproszenia działają przez sesję. |

Sprawdzone przez HTTP na osobnej, pustej bazie z testowym kontem. Token na trasie przeglądarkowej profilu bez ciasteczka zwrócił `200` dla innego użytkownika, gościa. Plan zapisany przez v1 zwrócił identyczny YAML po odczycie przez sesję właściciela. Częściowy `PUT /settings` zgubił motyw i układ zegara. `PUT /completed-workouts/{id}` z tablicą `sets` nadał serii nowy identyfikator.

## 1. Profil przez token

Najmniejsza przydatna wersja obejmuje identyfikację konta, eksport, podgląd zmian i zapis. Można ją wydać przed przeniesieniem generatora na serwer.

| Operacja | Kontrakt |
|---|---|
| `GET /me` | Zachowuje obecne pola. Dodaje `capabilities` i wersję kontraktu. Klient przed zapisem porównuje identyfikator z oczekiwanym kontem na danej instalacji. |
| `GET /wod-profile` | Zwraca profil `Athlete` jako JSON i silny `ETag`. Brak profilu daje `404 profile_missing`. |
| `GET /wod-profile/export` | YAML zgodny z importem w aplikacji. Domyślnie tylko zapisane dane. `?estimates=1` jawnie dołącza estymaty z historii. |
| `POST /wod-profile/preview` | Jeden z trzech wariantów wejścia, `yaml_source`, `profile` lub `patch`. Zwraca konto docelowe, wersję bazową, znormalizowany profil, zmienione i usuwane pola, ostrzeżenia oraz błędy ze ścieżkami. |
| `PUT /wod-profile` | Cały profil jako JSON lub YAML. Pierwszy zapis z `If-None-Match: *`, zastąpienie z `If-Match` z odczytu. Po zapisie klient ponownie pobiera profil. |
| `PATCH /wod-profile` | Zmiana wybranych pól z `If-Match`. Wynik przechodzi pełną walidację, jak przy imporcie. |

Wspólna usługa dla obu rodzajów uwierzytelnienia korzysta z [parseDocument, readProfile i writeDocument](../src/lib/wod/profile.ts). Zachowuje reguły użytkownika, aliasy, rozróżnienie pojedynczych odważników i par, preferencje, limity, progresję i pomiary. Zapis porównuje rewizję i aktualizuje rekord w jednej operacji. Tożsamość w v1 pochodzi wyłącznie z tokenu. Plik profilu nie wybiera właściciela. Istniejący interfejs zachowuje swój kontrakt z `revision`.

Przy przenoszeniu między instalacjami klient czyta profil źródłowy, pokazuje różnicę względem celu i zapisuje z **wersją celu**. Każda instalacja ma osobne poświadczenie. Serwer nie pobiera plików z podanego URL. Ponowienie identycznego importu pomija zapis. Estymaty nigdy nie stają się po cichu deklarowanymi ciężarami.

## 2. Od propozycji do linku

| Operacja | Wynik |
|---|---|
| `GET /wod/catalog` | Efektywne identyfikatory ćwiczeń, formatów, celów, skal, gotowości i sprzętu. Uwzględnia własne reguły, dostępność i przyczyny wykluczenia. |
| `GET /wod/context?day=…&time_zone=…` | Etap progresji, ostatnia praca, sygnały z RPE, pobliskie plany, zakres analizy i braki danych. Domyślnie bez notatek i HR. |
| `POST /wod/preview` | Propozycja z profilu lub podgląd na roboczej kopii profilu. Zwraca rozstrzygnięte parametry, `sheet`, czas, cele, uzasadnienia, ostrzeżenia, `yaml_source` i `basis`. |
| `POST /workouts/preview` | Walidacja dowolnego YAML timera, czasy, bloki, opcjonalna lista faz, zmiany stron i tryby licznika. Oddzielne wyniki `timer_ready` i `builder_editable`. |
| `POST /planned-workouts` lub `POST /workouts` | Rozszerzenie istniejącego zapisu o sprawdzenie propozycji, ochronę przed powtórkami i linki do zapisanej wersji. |

Przykładowe żądanie `POST /api/v1/wod/preview` dla standardowego katalogu

```json
{
  "day": "2027-01-03",
  "time_zone": "Europe/Warsaw",
  "request": {
    "goal": "mixed",
    "focus": "oalc",
    "minutes": 45,
    "seed": 17,
    "rack": { "singles": [24], "pairs": [24], "equipment": ["band"] }
  }
}
```

Wartości w przykładzie są wyborem na jedną sesję. Pominięte pola pochodzą z `requestFor`. Gdy zadania nie da się spełnić, API zwraca przyczynę i możliwe zmiany, np. dłuższy czas albo inny format. Zmiana celu wymaga jawnego wyboru.

Sprawdziłem ten przykład w obecnym silniku z `blankProfile(day)` i pustą historią. Wygenerował cztery bloki, w tym OALC i floor press. Czas wyniósł 37 min 10 s. YAML przeszedł walidację i ponowny import. Dostępność dwóch kul 24 kg nie wystarczyła do przypisania ciężaru roboczego. Dlatego proponuję, aby odpowiedź zawierała również taki fragment

```json
{
  "duration_s": 2230,
  "timer_ready": true,
  "builder_editable": true,
  "unresolved_loads": [
    { "movement": "oalc", "reason": "missing_reference" },
    { "movement": "floor-press", "reason": "missing_reference" }
  ]
}
```

`timer_ready` oznacza, że timer może odtworzyć plik. Agent sygnalizuje brak ciężarów, pozwala je uzupełnić lub zachować do wyboru przed startem. Celowo odciążone próby i ćwiczenia bez odważnika nie trafiają na listę braków.

### Jak zapisać ten sam wariant

1. Serwer ładuje profil i ten sam wycinek historii co Builder. Dziś to do 1000 sesji, serie pracy do końca wybranego dnia i do chwili obecnej, bez przyszłych wyników, oraz kalendarz w oknie ±16 dni. Edytowany plan pomija się przy ocenie obciążenia. Daty lokalne i granice dni wylicza wspólna funkcja ze strefą IANA, także przy zmianie czasu.
2. Ten sam kod wykonuje `context → generate → checkSheet → compile → validateWorkout`. UI zachowuje lokalną edycję. Wyjaśnienia i parametry zegara powstają z tej samej wersji [arkusza](../src/lib/wod/plan.ts). Generator nie wymaga klucza do modelu.
3. `basis` identyfikuje dzień, strefę, pomijany plan, rewizję profilu, dane treningowe, istotne wpisy planera, wersję reguł i silnika oraz skrót YAML. Zmiana samej notatki nie unieważnia wyniku. Korekta serii zmieniająca dane treningowe już tak.
4. Klient wysyła do `POST /planned-workouts` dokładny `yaml_source` i `basis` z wybranej odpowiedzi, `planned_for` w milisekundach oraz nagłówek `Idempotency-Key`. Bez wskazanej godziny stosuje południe w wybranej strefie, jak Builder. Serwer sprawdza aktualność w transakcji zapisu i nie losuje ponownie. Przy zmianie danych zwraca `409 stale_context` ze wskazaniem, co się zmieniło. Klient zachowuje edycje i może ponowić podgląd. Ręczne plany zachowują dotychczasową ścieżkę zapisu.
5. Odpowiedź planera zawiera `item.id` i względne linki `/wod?planned={id}`, `/timer?planned={id}` oraz `/big-picture?planned={id}`. Klient składa je z adresem właściwej instalacji. Link prowadzi do zapisanego planu i wymaga konta właściciela. Nie przenosi tokenu ani stanu karty.

## 3. Edycja, wykonanie i synchronizacja

### WOD i planer

- `POST /wod/alternatives` zwraca zamienniki wskazanej stacji z uwzględnieniem sprzętu, roli i opcjonalnego zachowania zegara. Można wskazać pojedyncze ćwiczenie w rozgrzewce.
- `POST /wod/transform` przyjmuje jedno źródło, czyli arkusz z podglądu, YAML, wpis planera, biblioteki lub zapisanej sesji, oraz listę operacji. Na początek `swap`, `lock`, `reroll`, `scale`, `set_load`, `match_clock` i `omit_loads`. Zwraca nowy podgląd i różnice. Operacje sprawdzają wersję źródła i oczekiwane ćwiczenie. Błąd dowolnego kroku odrzuca cały wariant.
- [Edycja](../src/lib/wod/edit.ts) przelicza zależne próby rozgrzewkowe i czas bloku. Blokady, ręczne ciężary i wymaganie wspólnego zegara pozostają wiążące. Gdy YAML daje się uruchomić wyłącznie w timerze, API zachowuje oryginalny plik i wskazuje niedostępną operację.
- `PATCH /planned-workouts/{id}` i `PATCH /workouts/{id}` pozwalają przenieść plan, poprawić opis lub zapisać zmieniony wariant. Przeniesienie dnia nie przepisuje YAML. Przy powiązaniu z programem serwer aktualizuje również datę w programie. Zmiana treści wymagająca przebudowania jego metryk wymaga obsługi przez adapter albo zapisu osobnej kopii.

### Historia

| Operacja | Zastosowanie |
|---|---|
| `GET /completed-workouts?view=summary&from=…&to=…&cursor=…` | Lekka lista po dacie wykonania. Porządek malejący po `COALESCE(started_at, finished_at, created_at)` i ID. Zakres od włącznie do wyłącznie. Serie pobierane zbiorczo. Dotychczasowy odczyt z `limit` i `offset` pozostaje. |
| `GET /completed-workouts/{id}/wod` | Oryginalny zapis z `completed_wods`. `has_wod` widoczne na liście. Dla starszych wpisów bez źródła `404 snapshot_missing`. Obecny plan mógł już się zmienić. |
| `POST /completed-workouts` | Rozszerzenie o opcjonalny `wod_source` przy imporcie. Jedna transakcja zapisuje wynik, serie, zweryfikowany YAML i powiązanie z programem. |
| `PATCH /completed-workouts/{id}` | Korekta RPE, notatek, jakości i wybranych serii po ich ID, z wersją całej sesji. Zachowuje inne serie, cele oraz powiązany YAML. Po zmianie przelicza metryki programu i odświeża dane generatora. |
| `GET /completed-workouts/{id}/similar` | Wspólny z historią ranking, przyczyny podobieństwa i statystyki. |

Przykład korekty jednej serii z nagłówkiem `If-Match` pobranym z odczytu sesji

```json
{
  "set_changes": [
    { "id": "set-42", "reps": 5, "rpe": 8, "quality": "breaks" }
  ]
}
```

Wynik to 5 wykonanych powtórzeń. Cel 6 łącznie, po 3 na stronę, pozostaje w `prescription`. Nie wyprowadzamy wykonania na każdą rękę z samej sumy. W [obecnym formacie](../src/lib/timer/lib/workoutTargets.ts) `weight` jest łącznym obciążeniem, `prescription.kg` planowanym ciężarem jednej kuli. Nowy widok jawnie rozdziela `target` i `actual` oraz `bells`, `kg_per_bell` i `total_kg`. Przy nieznanej liczbie kul zwraca brak danych. Niezatwierdzony czas rozciągania nie oznacza wykonanego przytrzymania.

### Ustawienia

`PATCH /settings` z treścią `{"settings":{"timer":{"bigPictureLayout":"halves","bigPictureProgress":"sets"}}}` zmienia tylko wskazane opcje. Serwer przyjmuje i zwraca wyłącznie dozwolone pola. Klucz BYOK pozostaje na urządzeniu, również przy eksporcie i starszym `PUT`.

Klient przechowuje ostatnią wersję serwerową oraz lokalne zmiany osobno dla każdego konta. Przy wejściu i po powrocie do karty pobiera aktualną wersję. Scala rozłączne zmiany, przy konflikcie tego samego pola daje wybór. W pierwszej synchronizacji zachowuje dotychczasowe preferencje urządzenia do rozstrzygnięcia rozbieżności. Zmiana zdalna nie przestawia widoku w połowie aktywnej serii. Analogicznie Builder sygnalizuje nowszy profil i pozostawia otwarty szkic do decyzji właściciela.

## 4. Wspólny trening, programy i HR

| Operacja | Zasada |
|---|---|
| `POST /planned-workouts/{id}/share/preview` | Pokazuje dokładną treść zaproszenia. Domyślnie pomija notatki, tagi i ciężary, także w zagnieżdżonych zadaniach. Ostrzega, że tytuły i swobodny tekst mogą ujawniać ciężary. |
| `POST /planned-workouts/{id}/share` | Jawne wysłanie na wskazaną nazwę użytkownika z wersją planu i skrótem zatwierdzonego podglądu. Jedna prośba daje jedno zaproszenie. |
| `GET /shared-workouts`, `PATCH /shared-workouts/{id}` | Skrzynka otrzymanych i wysłanych zaproszeń. Odbiorca może oznaczyć jako przeczytane, odrzucić albo zaakceptować. Akceptacja i kopia w jego planerze powstają w jednej transakcji. |
| `POST /program-runs/preview`, `GET /program-runs/{id}/compare` | Podgląd bez zapisu i porównanie cykli. Generowanie do planera już istnieje. |
| `GET /hr-interval-analysis`, `GET` i `POST /completed-workouts/{id}/hr-interval-analysis` | Lista, odczyt i zapis analizy. Przeliczenie z surowych próbek to osobna operacja po wydzieleniu obliczeń z UI. Wgrywanie pliku HR już działa i może zmienić czas sesji. |

Po stronie odbiorcy `match_clock` wykorzystuje [jego profil i dostępny sprzęt](../src/lib/wod/adapt.ts). Nadawca nie uzyskuje dostępu do jego danych. Test porównuje kolejność i długość **każdego** odcinka obydwu timerów. Zgodność całkowitego czasu to za mało.

## Wspólne zasady od pierwszego wydania

### Dostęp

Zostają dwie drogi uwierzytelnienia. Trasy UI korzystają z sesji i obsługują gości. V1 przyjmuje wyłącznie Bearer dla operacji na danych. Brak lub błąd tokenu zwraca `401`, cudzy zasób `404`. Identyfikator właściciela trafia do wspólnej usługi z warstwy uwierzytelniania. Sprawdzamy także obiekty powiązane, np. czy seria należy do wskazanej sesji i użytkownika. Są to osobne kontrole obiektu i operacji zgodnie z [OWASP API Security](https://owasp.org/API-Security/editions/2023/en/0x11-t10/).

Jeden token obejmuje funkcje treningowe właściciela. Wystawianie i cofanie tokenów pozostaje na stronie konta. Nie dodajemy ról, zakresów ani osobnego panelu administracyjnego. Używamy HTTPS poza lokalnymi testami, prywatne odpowiedzi mają `Cache-Control: private, no-store`. Klucze pozostają poza linkami do treningu.

### Zapis i zgodność

- **Konflikty.** Silny `ETag` zwracany przez odczyt. Nowe operacje edycji wymagają konkretnej wersji w `If-Match`. Brak warunku daje [428](https://www.rfc-editor.org/rfc/rfc6585.txt), nieaktualna wersja [412](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1). Istniejące PUT i DELETE obsługują warunek opcjonalnie. Aktualizacja z UI, import i edycja przez API zmieniają tę samą rewizję. Zmiana w otwartej karcie nie może bez ostrzeżenia nadpisać zapisu agenta.
- **Zmiana części pól.** Profil i ustawienia stosują [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396.txt). Brak pola zachowuje wartość, `null` usuwa opcjonalny wpis, tablica zastępuje całą listę. Klient dodający sprzęt pobiera i scala listę przed zapisem. Korekty serii używają odrębnego dokumentu `set_changes` i stabilnych ID.
- **Ponowienia.** `Idempotency-Key` dla operacji tworzących wpisy lub wysyłających zaproszenia. Klucz jest unikatowy w obrębie konta, operacji i docelowej ścieżki. Ten sam klucz z tymi samymi danymi zwraca zapisany wynik, z innymi danymi daje `409`. Zapis klucza i zmiany w jednej transakcji, sprawdzenie uprawnień także przy powtórzeniu. Proponowana retencja 24 h. Importy wielodniowe dodatkowo utrzymują mapę ID z instalacji źródłowej.
- **Walidacja.** Błędny JSON daje `400`, zbyt duże dane `413`, niewykonalny wariant lub niepoprawne pole `422`, przekroczenie limitu `429`. Stare pole `error` pozostaje tekstem. Dochodzą `code`, `issues[]` z nazwą pola, `request_id`. Ograniczenia rozmiaru, rozwiniętych serii, plików HR i kosztu generacji sprawdzamy przed drogimi operacjami. Błędne dane nie mogą zmienić się w pusty dokument i trafić do bazy.
- **Kontrakt.** [OpenAPI](../src/routes/api/v1/openapi.json/+server.ts) i [opis główny](../src/routes/api/v1/+server.ts) powstają ze wspólnego rejestru. Każda operacja ma unikatowy `operationId`, informację o skutkach zapisu, schematy, przykłady i błędy. Test porównuje trasy z kontraktem. Zachowujemy istniejące pola, aliasy, znaczenie dat w milisekundach oraz YAML. Dla nowych parametrów dat kalendarzowych wymagamy strefy albo zapisanej preferencji konta.

## Kolejność wdrażania i odbiór

Każdy krok dostarcza własną część OpenAPI i testy HTTP na tymczasowej bazie SQLite. Przeglądarka służy wyłącznie do oddzielnych testów zgodności interfejsu. Skrypt integracyjny wykonuje cały scenariusz tokenem.

| Kolejność | Zakres zmiany | Warunek odbioru |
|---|---|---|
| 1A | Zachować Bearer. Dodać identyfikację możliwości, ochronę rewizji, testy dotychczasowego v1. | Stare integracje działają, cofnięty token nie działa. Dwa testowe konta nie widzą wzajemnie swoich danych. |
| 1B | Wydzielić usługę profilu z obsługi sesji, dodać pięć operacji profilu. | Eksport → podgląd → import na czyste konto → ponowny eksport, bez ciasteczka. Zmiana profilu w międzyczasie przerywa zapis. To pierwszy samodzielny punkt wydania. |
| 2 | Wydzielić odczyt danych treningowych i logikę publikacji z Buildera. Dodać katalog, kontekst, podglądy, zapis i linki. | Te same dane, dzień, strefa, wersja silnika i ziarno dają zgodne cele, ciężary, YAML oraz fazy w UI i API. Dwa identyczne żądania po utracie odpowiedzi dają jeden wpis. |
| 3 | Dodać operacje na blokach, synchronizację ustawień, odczyt źródła i korekty historii. Ujednolicić rewizje po obu stronach. | Zmiana jednej serii zachowuje pozostałe ID i wpływa na kontekst następnego WOD-u. Ustawienie z API jest widoczne na laptopie. Testujemy również przełom dnia i zmianę czasu. |
| 4 | Udostępnianie, programy, HR, eksport i wznawialny import historii. | Dwie osoby ćwiczą według zgodnych zegarów. Ponowienie przyjęcia zaproszenia nie dubluje planu. Migracja odtwarza powiązania między planem, wynikiem i HR oraz raportuje braki. |

W kroku 1B warto dodać małego klienta `kb` z nazwanymi instalacjami, oczekiwanym ID konta, podglądem różnic i wynikiem JSON. Kolejne kroki dokładają polecenia WOD i historii. Klient wywołuje wyłącznie publiczny kontrakt, dzięki czemu te same operacje są dostępne dla agenta i zwykłego skryptu.

### Granica dostępu do urządzenia

Serwer nie widzi niezapisanego szkicu, licznika powtórzeń ani bieżącej fazy w zamkniętej karcie. Do pracy między urządzeniami wystarczy najpierw zapisany plan. Jeśli potrzebna będzie edycja przed wpisaniem do kalendarza, kolejnym zasobem będzie prywatny `/wod-drafts` z rewizją i jawnym zapisem z Buildera. Zdalne sterowanie działającym timerem wymaga oddzielnego projektu z podłączonym urządzeniem. Kamera, mikrofon, obraz i lokalne klucze pozostają poza tym API.
