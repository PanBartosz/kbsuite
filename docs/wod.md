# Generator WOD w KB Suite

W **WOD** układasz trening na wybrany dzień. Możesz wykonać go od razu, zapisać w kalendarzu lub zachować jako wzór. Do uruchomienia wystarczy konto anonimowe w bieżącej instalacji. Do wysłania zaproszenia drugiej osobie potrzebne są konta z nazwami użytkowników.

Obliczenia odbywają się w przeglądarce. Profil, zapisane treningi i wyniki przechowuje serwer tej instalacji. Generator korzysta z jej historii. Nie wymaga klucza do modelu językowego. [Podstawy WOD i GS](wod-methodology.md) oraz [analiza programowania, źródeł i testów](wod-programming.md) wyjaśniają, które decyzje wynikają z badań, a które są założeniami programu.

## Pierwszy trening

1. Wejdź w **WOD** albo wybierz datę w **Planner → Build WOD**. Jeśli masz plik profilu, użyj **Import profile**. Najpierw zobaczysz ustawienia do sprawdzenia. Dopiero zapis zastosuje je na koncie.
2. W **Equipment** podaj masy w kg. Możesz łączyć zakresy i listy, np. `6-16/2, 20, 22.5`. **Matching pairs** oznacza kg jednej sztuki. Z każdej pary można też użyć jednej kuli. Pusta lista oznacza trening bez kettli. Osobno zaznacz dostępne akcesoria. **Use weights from History** dodaje rozpoznane ciężary do przeglądu.
3. W **Training** wybierz tryb, datę początku, czas, preferowaną stronę i cel. **Return after a break** stopniowo zwiększa pracę na podstawie wyników. W **Priority GS lift** możesz wskazać powtarzalny bój albo zostawić wybór na podstawie bieżącego cyklu. **Max automatic increase · %** ogranicza skok między ciężarami. Zero zatrzymuje automatyczne podwyżki względem ostatniego porównywalnego wpisu. **Complement an existing plan** służy do lżejszych sesji obok programu. **Regular training** stosuje stały etap bazowy z korektami na podstawie gotowości i ostatnich wyników. Zmiana daty początku od nowa wyznacza etap. Zachowuje dziennik.
4. W **Exercises** zaznacz preferencje i wykluczenia. **Kg** oznacza własny typowy ciężar roboczy na jedną kulę, **Limit** jest górnym ograniczeniem sugestii. Podaj powtórzenia na okno albo tempo pracy ciągłej. Puste komórki pozostawiają dobór generatorowi. Wyszarzone wskazówki pochodzą z wcześniejszych pomiarów.
5. Kliknij **Build my WOD**. Sprawdź **Why this session** i dobierz ciężar w rozgrzewce. Szczegóły techniczne rozwiniesz ikoną informacji przy ruchu. **New** oznacza brak rozpoznanego wykonania danej odmiany. W razie problemu z techniką przerwij serię lub wybierz prostszy wariant.

## Jak sterować różnorodnością

**Adaptive mix** rozkłada akcenty między GS, wyciskanie i kondycję. Przykładowo 50% przy sile oznacza dążenie do obecności tego bloku mniej więcej w połowie sesji. Sesja hybrydowa może spełniać kilka celów. Suwak **Movement variety** zmienia preferencję dla nowych ćwiczeń i rozciągań. Wartość 60 nie oznacza 60% nowych ruchów.

| Potrzeba | Działanie |
| --- | --- |
| Chcę dzisiaj ćwiczyć rwanie | Wybierz **Movement & format → Include an exercise** i konkretny ruch. Możesz jednocześnie wskazać format. |
| Chcę zacząć od wyciskania | Wybierz **Press priority** lub **Press & conditioning**. |
| Mam mniej energii | Wybierz **Low**. Przebuduje to trening z ograniczeniem trudności. Użyj **Lighter**, jeśli chcesz zachować te same ruchy. |
| Dzisiaj nie mam pary albo chcę pominąć ruch nad głową | Zmień **Today’s equipment**, wybierz **Skip today** dla ruchu lub **Avoid a pattern** dla całej grupy. Zmiany dotyczą tylko szkicu. |
| Chcę wymienić ćwiczenie bez zmiany zegara | Kliknij nazwę ćwiczenia ze strzałkami. W pierwszej grupie znajdziesz najbliższe zamienniki o tym samym czasie. Pozostałe propozycje są oddzielone według wpływu na zegar. Przy zmianie długości widać różnicę. Ikona informacji otwiera wyłącznie wskazówkę techniczną. |
| Podoba mi się część sportowa | Zablokuj blok kłódką i wybierz **New variation**. Strzałka przy bloku zmienia tylko ten blok. |
| Chcę sam ustawić objętość | Zmień liczbę cykli, format, cele i kg. Ikona suwaków rozwija czasy, przejścia, kolejność i wartości szczebli drabiny. |
| Chcę dostosować wcześniej wykonany trening | Otwórz **History → Open as WOD**. Dla zapisanego szablonu wybierz **Adapt WOD** w Planner lub Workouts. |
| Chcę zupełnie nowy ruch | W **Profile → Exercises → New movement** określ role, wzorce, sprzęt, strony, trudność, tryb licznika i wskazówkę techniczną. Rodzina ruchu łączy ćwiczenie z przygotowaniem i dodatkami. Przy próbie wskaż, do jakich bojów służy. Dla mobility możesz wybrać obszar oraz przytrzymanie lub ruch czynny. |

Zmiana dnia, celu, gotowości lub filtrów układa propozycję od nowa. **Undo** i **Redo** pozwalają wrócić do wcześniejszej wersji w trakcie edycji. Sprzeczne ograniczenia pozostawiają dotychczasową wersję. Jeżeli po zablokowaniu bloku zmienisz sprzęt, najpierw sprawdź, czy sprzęt z zablokowanego bloku jest wciąż dostępny.

**Minutes** jest limitem razem z odliczaniem, przejściami i przerwami. Przy powrocie część czasu może zostać wolna. Generator ogranicza dawkę treningu i zabezpiecza czas na przygotowanie oraz ćwiczenie zakresu ruchu. Jeśli po ułożeniu pracy zostają wolne minuty, może się w nich zmieścić pełna para ćwiczeń mobilności. Nie dodaje się z tego powodu kolejnych serii roboczych. Po ręcznej edycji wolno przekroczyć limit. Generator wyświetli różnicę. Oś czasu pozwala przejść do bloku. Ukośne kreski oznaczają przerwy i przejścia. Kolor pokazuje okna pracy wraz z ewentualnym odpoczynkiem do końca minuty.

**Add block** wstawia dodatkową część zgodnie z kolejnością celu. Praca siłowa trafia przed końcową mobilność. Generator szuka ćwiczeń pasujących do wcześniejszych bloków i sprzętu oraz zegara, który zmieści się w wolnym czasie. Jeżeli nie da się spełnić wszystkich ograniczeń, ręcznie dodany blok może wymagać skrócenia. **Session** i **Why this session** pokazują przekroczenie limitu dla całego treningu także przy podziale jednego boju na kilka części. Suwaki w nagłówku bloku otwierają m.in. zmianę kolejności. Przycisk podaje przyrost czasu. Ustawienie fokusu na przycisku lub wskazanie go kursorem pokazuje format, nowy czas sesji i ewentualne ostrzeżenia. Dodanie pierwszego boju do dnia z samą mobilnością może wydłużyć automatyczną rozgrzewkę i przerwę przed odważnikiem. Własny czas, blokada lub wspólny zegar zachowują pierwszeństwo. Przy zmianie struktury opis **Custom order** i YAML odnoszą się do nowej kolejności. Wybrany cel nadal służy do zbudowania kolejnej propozycji. Cofnięcie dodania przywraca również poprzednią rozgrzewkę.

## Widok Big Picture

W **Settings → Big Picture** lub pod przyciskiem **Layout** przy zegarze wybierz jeden z sześciu układów i kliknij **Save settings**. Możesz to zrobić w trakcie serii. **Classic** przywraca dotychczasowy układ. Na szerokim ekranie wybrany układ obowiązuje przez cały trening, w oknie i na pełnym ekranie. W przerwie zegar odlicza odpoczynek, a wyświetlany cel powtórzeń dotyczy następnej serii. Podczas rozgrzewki i mobilności w trybie **Continuous** listę ćwiczeń zobaczysz w miejscu podglądu kamery. Telefon i nakładka na kamerę zachowują własne widoki.

Pasek postępu wybierasz osobno. **Time** pokazuje proporcje czasu pracy, odpoczynku i przejść. **Sets** daje krótkim seriom więcej miejsca. Liczby oznaczają kolejne serie, a **R** i **L** wskazują stronę przy osobnych odcinkach. Kreskowane fragmenty oznaczają przerwy i przejścia. Kliknij pasek, aby otworzyć plan i rozwinąć wskazówki **Instructions**. Opcja **Simple** przywraca dwa proste paski. Zmiany widoku nie wpływają na plik YAML ani na wynik treningu.

## Rozgrzewka i praca nad zakresem

**Profile → Training** ustala zwykły czas, liczbę sesji w tygodniu i priorytety. W **Warm-up & mobility** na arkuszu zmieniasz ustawienia tylko dla tego szkicu. Puste pole czasu pozwala dobrać go automatycznie. Jeśli zmiana nie mieści się w limicie, dotychczasowe serie pozostają na miejscu. W razie potrzeby najpierw skróć wybrane zadanie lub podnieś limit. Zmiana samego limitu może ułożyć nową propozycję.

### Jak czytać rozgrzewkę

W **Timer** i **Big Picture** rozgrzewka i mobilność domyślnie mają po jednym zegarze (**Continuous**). Lista pozostaje na ekranie. Po kliknięciu nazwy zobaczysz wskazówki. Czas na zmianę pozycji i odpoczynek wchodzi do czasu bloku. **Skip block** pomija resztę całego bloku. Przed startem możesz wybrać **Guided**, żeby timer odliczał każdą serię i przerwę. Wybór dotyczy tej sesji i nie zmienia współdzielonego pliku YAML. Własne komunikaty, metronom, aktywny licznik i zadania złożone zachowują osobne odcinki.

W **Profile → Equipment → Band** wybierz, które ruchy wolisz przed pracą nad głową. Do wyboru jest przekładanie gumy nad głową, rozciąganie z przodu oraz wariant nisko za biodrami. W **Exercises** możesz wykluczyć dowolny wariant. Gdy dziś nie masz gumy, odznacz ją w **Today’s equipment** i wybierz **Apply for today**. Współdzielony lub zablokowany blok może wymagać ręcznej podmiany.

[Przykład rozgrzewki z przekładaniem gumy](https://experiencelife.lifetime.life/article/fit-focused/) pokazuje, gdzie można włączyć taki ruch. [Badanie aktywności mięśni podczas rozciągania gumy](https://pubmed.ncbi.nlm.nih.gov/35391860/) opisuje wpływ kierunku ruchu i ustawienia dłoni. Nie potwierdza przewagi wariantu za plecami ani konkretnej liczby powtórzeń. W aplikacji są to edytowalne propozycje.

- Przy GS, wyciskaniu i kondycji domyślne przygotowanie trwa 12 min, a przy limicie poniżej 35 min zwykle 10 min. Lekka sesja z samą mobilnością może mieć krótszy początek. Własny czas rozgrzewki można ustawić w przedziale 6–30 minut.
- Rozpocznij od łatwego ruchu, sprawdź potrzebne zakresy, przećwicz konkretne elementy i zrób próby do serii roboczych. Próba otwierającego boju jest zwykle ostatnia. Odważnik próbny jest lżejszy. Jeżeli nie ma właściwej kuli lub pary, program może wybrać próbę bez ciężaru. Przy trudniejszym, znanym ruchu i dostępnych dwóch niższych obciążeniach może pojawić się krótki drugi stopień.
- Jeśli widzisz jednocześnie czas i powtórzenia, wykonaj tylko wskazaną liczbę ruchów w oknie i odpocznij. **0:30 / side** oznacza po pół minuty na każdą stronę. W edycji **seconds per interval** dotyczy jednego odcinka. Przy zmianie w połowie jest to 60 sekund. W dwóch osobnych odcinkach ustawiasz po 30 sekund. **Passes** powtarza cały krok. Strzałka przy tytule zwija przebieg, ikona suwaków otwiera edycję.
- Kliknięcie nazwy ćwiczenia otwiera zamienniki z tej samej części przygotowania. Po zmianie głównego ruchu odblokowane przygotowanie może dostosować się do niego. Po zmianie samego ciężaru sprawdź powiązaną próbę. Zablokowany blok zachowuje własne wartości i może wymagać ręcznej korekty.

### Jak śledzić mobilność

Po **Continuous** w podsumowaniu zaznacz **Done** przy wykonanych odcinkach albo wpisz faktyczny czas w sekundach. Gdy brakuje potwierdzenia, zegar nie przypisuje czasu do konkretnego przytrzymania. **Other block time** obejmuje pozostały czas, w tym przejścia i ćwiczenia rozliczane powtórzeniami. Zbiorcze potwierdzanie pomija przerwane bloki. W historii **6 reps @ 32 kg · Target 6 total · 3/side** oznacza sześć zapisanych powtórzeń z 32 kg i plan po trzy na stronę. Licznik mierzy sumę.

- **Mobility focus** określa obszar. Do wyboru są zasięg nad głową, wyprost biodra, staw skokowy, zawias biodrowy, obrót tułowia, pozycja rack i rotacja biodra. **Follow the lifts** uwzględnia bieżące ruchy, dotychczasową praktykę i ostatnie decyzje przy sprawdzaniu zakresu. Wybór konkretnego przytrzymania dostosowuje akcent. Zmiana obszaru zwalnia wcześniejszy wybór ćwiczenia z innego obszaru.
- Standardowy blok ma do 9 minut. **Wind down** służy uspokojeniu oddechu. Dalej są przytrzymania (**Hold**) oraz spokojny ruch czynny (**Active control**). Kliknięcie przytrzymania pokazuje inne przytrzymania z tego obszaru. Zamiana wariantu jednoczesnego na dwie strony zachowuje czas na każdą stronę i może wydłużyć cały blok.
- **Weekly holds · min per side** dotyczy głównego obszaru. Przy domyślnych 6 minutach tygodniowo i trzech wizytach program stara się zarezerwować 2 minuty na stronę na sesję. Trzy przytrzymania obustronne po 40 s dają po 2 minuty na stronę. Po 40 sekund osobno na każdą stronę oznacza 4 minuty pracy. Sześć odcinków oddziela pięć przerw. Przy przerwach po 10 sekund ten fragment timera trwa łącznie 4 minuty i 50 sekund. Czas na zmianę pozycji pozostaje poza sumą przytrzymań. Typowa planowana porcja jest ograniczona do 1–3 minut na stronę i może być mniejsza przy krótkim zegarze. Nie ma obowiązku nadrabiania braków.
- **Why this session → Mobility practice** zestawia plan z potwierdzonymi przytrzymaniami z ostatnich siedmiu dni. Czas rozgrzewki, przejść, ruchu czynnego i wyciszenia pozostaje poza sumą. Wykres odnosi krótszą stronę do celu. **Profile → Mobility** pozwala przechować opis, a przy wybranych próbach także centymetry. Powtórz próbę przed treningiem w tych samych warunkach. Decyzję o priorytecie podejmujesz samodzielnie. Pomiary nie zmieniają ciężarów i nie są wysyłane z WOD-em.
- Gdy na arkuszu osobistego treningu brakuje końcowej mobilności, możesz zobaczyć **Add** z łącznym czasem po dodaniu bloku albo **Build separately**. Pierwsze rozwiązanie zachowuje wszystkie dotychczasowe serie i w razie potrzeby podnosi limit. Drugie otwiera oddzielny, edytowalny WOD z własną rozgrzewką dla wybranego obszaru. Ustaw datę i kliknij **Add to Planner**, potem **Back to original WOD**. Samo otwarcie niczego nie zapisuje w kalendarzu. Niezależnie można wybrać **Mobility only** jako cel dnia.

## Dwie osoby, wspólny zegar

1. Wybierz **Save & share → Save to Planner & share**. Przy zapisanym planie użyj **Share planned WOD**. Zaznaczone **Let them choose their own weights** usuwa z wysyłanej kopii pola `weight` i `load` w seriach i ich krokach. Zaproszenie zachowuje opis, tytuł, wskazówki i notatki. Sprawdź, czy ręcznie wpisany tekst nie zawiera danych, które chcesz zachować dla siebie.
2. Druga osoba przyjmuje zaproszenie i otwiera swoją kopię przez **Adapt WOD**. Jeśli nie ma jeszcze profilu, może uzupełnić sprzęt i zapisać ustawienia z włączonym **Keep the current WOD and my edits**.
3. **Match my profile** pokazuje podgląd własnych ciężarów, obniżonych w razie potrzeby celów i proponowanych zamienników dla niedostępnych ćwiczeń. Przy kilku możliwościach można wybrać wariant. Zmiany wymagają **Apply to draft**. Generator zachowuje czasy pracy, przerwy i liczbę cykli. Gdy nie da się zachować zegara lub format przekracza ustawiony poziom, wskazuje blok do ręcznego przeglądu.
4. Jeżeli różnią was tylko obciążenia, wystarczy **Save & share → Use my profile weights** albo **My loads** przed startem timera. Pierwsze działanie zmienia odblokowane stacje w szkicu. Drugie dotyczy tylko uruchamianej sesji. Zmiana grupy w timerze obejmuje wszystkie wystąpienia ćwiczenia z taką samą liczbą kul. Niezmienione grupy zachowują indywidualne ciężary. Serie próbne są oddzielne. Gdy po zmianie w **My loads** próba waży tyle samo lub więcej niż seria docelowa, timer pokazuje ostrzeżenie. Można wpisać mniejszy ciężar albo wyczyścić wartość dla próby.
5. Przy **Keep timer when scaling** skala zmienia cele i kg. **More volume** wymaga miejsca na cały cykl. Jeśli nie mieści się w budżecie i można zwiększyć limit, pojawi się propozycja wydłużenia. Po ręcznej podmianie ruchu lub formatu porównajcie zegary. Dwa kolejne okna na strony trwają dłużej niż jedno z przełożeniem.
6. Uruchomcie tę samą oś czasu. Obie osoby osobno zapisują wyniki. Aplikacja nie synchronizuje sieciowo startu ani pauz. Możecie też użyć jednego wspólnego zegara i odrębnych wpisów.

Bez zaproszenia wybierz **Save & share → YAML without weights → Download** i przekaż plik drugiej osobie. Odbiorca wybiera **Open WOD** na ekranie pierwszej konfiguracji lub **Save & share → Open WOD**. Może wczytać plik albo wkleić tekst i kliknąć **Review YAML**. Przed otwarciem sprawdzi czas, liczbę bloków i opcjonalnie usunie obciążenia. **Open draft** otwiera kopię w tej karcie. Dalej można dopasować ją przez **Match my profile**. Przy pierwszym wejściu wybierz **Set up profile** i pozostaw zaznaczone **Keep the current WOD and my edits**.

Osobisty szkic i plik z zewnątrz są rozdzielone. Kolejny import zastępuje poprzedni plik w pamięci zakładki. Sam adres w pasku przeglądarki nie przenosi treningu. Zapisz ważne zmiany przed wczytaniem kolejnego pliku lub odświeżeniem karty. Własne definicje użytych ruchów i formatów mogą podróżować w `wod.catalog`. Ich otwarcie nie zmienia biblioteki ani profilu odbiorcy. Ręcznie utworzone treningi YAML można otworzyć przez **Open in Timer**.

### Wspólne urządzenie

Na koncie gościa wybierz **Register to share**. Jeśli to Twoje wpisy, zaznacz **Keep my guest workouts, history, WOD profile and settings**. Po założeniu konta wrócisz do formularza udostępniania. Wysyłkę zatwierdzasz osobno. Bez zaznaczenia tej opcji utworzysz oddzielne konto. Jeśli masz już konto, przed zalogowaniem pobierz plik treningu i wyeksportuj potrzebny profil. Po zmianie konta możesz stracić dostęp do danych gościa.

Nowe kopie timera są przypisane do konta. Gdy w innej karcie zmieni się konto, zapis wyniku zostanie wstrzymany. Wróć do właściwego konta i ponów zapis. **Account → Sign out** pozostawia w przeglądarce ustawienia urządzenia i ewentualny lokalny klucz AI. Na wspólnym komputerze można korzystać z oddzielnych profili przeglądarki.

## Timer i dziennik

- **Start → Timer** i **Start → Big Picture** uruchamiają dokładnie widoczną wersję, także przed zapisem. Rozpoczęcie zmienionego WOD-u w dniu oryginalnego planu pozwala powiązać wynik z planem bez nadpisywania go. **Update plan** zapisuje zmiany. **Save as separate plan** tworzy oddzielny wpis. Zapis na inny dzień także tworzy nowy wpis.
- **Split evenly** oznacza jeden przedział z równą liczbą powtórzeń na strony. W odcinku GS w tempie wskazanie ręki zmienia się w połowie czasu. **R → L** pokazuje kolejność stron. **Switch halfway** oznacza zmianę w połowie, również po pauzie. **Separate intervals** oznacza osobne odcinki dla obydwu stron. Domyślne jednostronne przytrzymania mają dwie oddzielne wskazówki i pola potwierdzenia. Starsze WOD-y zachowują swój podział. W drabinie powtórzeń edytujesz wartość szczytową. Poszczególne szczeble widać pod nią. Gdy liczba powtórzeń wymaga wyrównania stron, timer pokazuje wynikowe tempo.
- Licznik ma tryby `lockout` i `swing`. Brak wejścia w kadr, błędna detekcja czy ręczne pominięcie serii mogą zmienić wynik. Przed zapisem sprawdź automatyczne liczby. Aplikacja nie rozpoznaje dowolnej sekwencji ruchów z kamery. **Confirm counted reps** potwierdza odczyty po ich sprawdzeniu. Niepotwierdzone odczyty nie awansują boju. Można je skorygować później w History.
- Przy AMRAP, obwodach z limitem i kompleksach wpisujesz pełne rundy i dodatkowe powtórzenia w kolejności zadań. Przykładowo 2 rundy po 6 przysiadów i 4 pompki oraz 3 dodatkowe powtórzenia dają 15 przysiadów i 8 pompek. W historii będzie pięć rozpoczętych serii i czas jednego obwodu. Zegar nie wymyśla międzyczasów.
- **Use planned weights** oraz **Confirm remaining reps** uzupełniają luki po Twoim potwierdzeniu. Przytrzymania i inne ruchy czasowe potwierdzasz oddzielnie. Puste pole oznacza brak pomiaru. Jeśli faktyczny wynik to zero, wpisz zero. Automatycznego zera z kamery generator nie traktuje jako niezaliczonej próby.
- **Technique & rest** pozwala osobno dla każdego boju lub wyciskania zaznaczyć kontrolę, potrzebę dłuższych przerw albo pogorszenie techniki. Dotyczy wszystkich serii tego ruchu w sesji. Zgłoszenie trudności wpływa na następną dawkę nawet przy wykonanej liczbie powtórzeń. Można je zmienić w History.
- Podaj **Session RPE** w skali 1–10, jeśli chcesz dostarczyć informacji o odczuwalnym wysiłku. Ocena całej sesji różni się od zapasu powtórzeń konkretnej serii. Bez tej oceny generator wciąż uwzględnia wykonane ruchy przy kolejnych wyborach, ale dzień nie daje dodatniego punktu progresji.

**Save to Workouts** zachowuje wersję w bibliotece. Szkic osobisty jest przypisany do konta, daty treningu i bieżącej karty przeglądarki do końca dnia. Przejście do History i z powrotem zachowuje kompatybilny szkic. Po zmianie wyników, profilu w innej karcie lub zasad przygotowania wybierz **Rebuild with updates**, aby świadomie przeliczyć propozycję. **Undo** przywróci wcześniejszą wersję. Poprawienie samych notatek w historii nie przebudowuje treningu. Usunięcie własnego ruchu z biblioteki może uniemożliwić odtworzenie starego szkicu. Zapisz ważne wersje w bibliotece, planerze lub jako plik. Ręczne rozszerzenia YAML można nadal edytować i uruchamiać. Gdy kreator nie potrafi wiernie odtworzyć nietypowych faz, odsyła do edytora zamiast przepisywać trening.

Jeżeli w timerze widzisz **Device only**, kopia jest zapisana w tej przeglądarce. Po odzyskaniu połączenia wybierz **Load** w odpowiednim wierszu, sprawdź wersję i kliknij **Save workout**. Przez **Edit workout → Browse older workouts → Load a copy** można otworzyć starsze treningi zapisane na tym urządzeniu bez przypisanego konta. Zapis doda kopię do biblioteki bieżącego konta. W przypadku zsynchronizowanych treningów potwierdzenie **Delete** usuwa zapis z konta i z pamięci timera.

## Historia i sposób wyliczania propozycji

**Why this session → Weights in this session** pokazuje dokładnie te same ciężary co **Session** i dokument timera. Litera i numer, np. **B.1**, oznaczają ten sam wiersz. Kliknięcie ołówka przenosi do odpowiedniego pola. Po rozwinięciu widać punkt odniesienia, korekty, zaokrąglenie w dół do dostępnej masy i ewentualną różnicę po ręcznej zmianie. Masa z dziennika pojawia się tylko z opisem swojej roli. Liczba przed znakiem × oznacza liczbę odważników.

Dalsze sekcje pokazują cel każdego bloku, ostatnie dopasowane sesje, sąsiednie plany, etap, potwierdzoną praktykę i rozkład akcentów. Generator pobiera do 1000 zakończonych sesji na koncie do końca wybranego dnia, z pominięciem przyszłych wyników. Odczyt do analizy pomija załączniki tętna i notatki.

- Domyślne okno archiwalne to 730 dni. Nowe wykonania po wybranej dacie rozpoczęcia mogą decydować o etapie. Na rozkład kolejnych bloków wpływa ostatnich 6 sesji z głównym akcentem z 28 dni. Niedawne powtórki są oceniane w horyzoncie 7 dni z okresem połowicznego zaniku 2 dni. Sąsiednie plany w zasięgu 2 dni pomagają uniknąć nakładania się pracy.
- Dawna popularność ruchu daje ograniczoną, logarytmiczną premię. Wybór uwzględnia rolę, bliskość do ruchów startowych GS, podobieństwo wzorców, faktycznie zrobioną objętość, nowość i dopasowanie do czasu. Rozgrzewka nie obciąża wzorca tak jak blok główny. Zbliżone ruchy w przygotowaniu są przydatne, a przy dodatkach generator premiuje uzupełnianie braków.
- Najpierw liczy się ręczny punkt odniesienia. Dane z jednoznacznych serii mogą dostarczyć lokalnego oszacowania. Przy standardowych regułach do wyznaczenia roboczej masy z dawnych wyników potrzeba co najmniej dwóch sesji dla tego ruchu i liczby odważników. Generator przyjmuje medianę na ruch w sesji i medianę ważoną między sesjami. Dziesięć minut jednego EMOM nie daje dziesięciu głosów. Automatyczne pomiary mają domyślnie niższą wagę. Zapisany ciężar wyliczony na powrót nie staje się kolejną pełną bazą do ponownego przemnożenia.
- Przy starszych wpisach `policy.referenceFilters` rozpoznaje całe słowa lub frazy w nazwie rundy i serii. Rozgrzewki, testy i warianty zmieniające chwyt pozostają w archiwum, ale nie wyznaczają typowego ciężaru, powtórzeń ani tempa. W **Why this session** rozwiń wiersz ciężaru, aby zobaczyć liczbę porównywalnych sesji i przyczyny wyłączeń. Etykiety można zmienić w **Profile → Rules**. Tytuły i notatki nie uruchamiają tego filtra. Przy nowym WOD-zie o roli zadania decydują jego pola strukturalne.
- W **Equipment** można włączyć **Suggest weights for related variations**. Bez własnego wyniku dla wariantu generator może wtedy wykorzystać jedną wskazaną bazę z ustawień ruchu. Wymaga ręcznego ciężaru lub co najmniej dwóch sesji z informacją o obciążeniu. Nie korzysta z łańcuchów oszacowań. Wariant pozostaje nowy, a jego tempo i powtórzenia są niezależne. Gdy nie ma odpowiedniego ciężaru poniżej limitu, zostaje **Open**.
- W trybie powrotu jeden dzień liczy się najwyżej raz. Do dodatniego wyniku potrzeba potwierdzenia pracy głównej, RPE oraz, gdy są cele powtórzeń, wyników dla odpowiedniej części serii. Rozgrzewka, mobilność i same dodatki nie awansują etapu. Domyślne `repConfidence` wynosi 0,60. Przy `minimumCompletion` równym 0,85 seria osiąga próg po wykonaniu 85% celu, a sesja potrzebuje 85% udanych serii spośród ocenionych. Wysokie RPE, duże przekroczenie zakładanego wysiłku lub istotne braki obniżają wynik dnia. Etap nie spada poniżej pierwszego.
- Postęp boju wymaga dodatkowo realizacji jego celów w potwierdzonych seriach z zapisem masy, pełnych odcinków w rytmie i odczuwalnego wysiłku do poziomu planowanego. Zmiana ręki w połowie minuty oznacza 30 s pracy ciągłej jedną ręką. W formacie **One minute per arm** ręka pracuje pełne 60 s, po przerwie zmienia się strona. Zwiększenie czasu ciągłego jest osobnym krokiem. Tempo jest oceniane po wyrównaniu stron i zaokrągleniu liczby powtórzeń w każdym odcinku. Kiedy rośnie ciężar, długość odcinka lub cel powtórzeń, generator może pozostawić dłuższą przerwę z poprzedniej próby. Podczas ręcznej edycji widać, który warunek zostaje przekroczony.
- W wieloetapowym powrocie automatyczne podniesienie ciężaru wymaga domyślnie dwóch różnych udanych dni z tą samą masą i dostępnego następnego rozmiaru w limicie 10%. Gdy przypadkowa zmiana zegara oznaczałaby spadek, z którego kolejny krok byłby za duży, znaczenie ma również dostępność formatu z dotychczasową masą. Ustawienie `policy.rackGapPenalty` pozwala zmienić siłę tej preferencji. [Tabela etapów](wod-programming.md#jak-czytać-domyślne-etapy-powrotu) i [test różnych mas na półce](wod-programming.md#kiedy-zmiana-formatu-utrudnia-powtórzenie-udanej-serii) pokazują, jak to działa.
- Powtarzające się niedobory ręcznie zapisanych powtórzeń w ostatnich 14 dniach mogą obniżyć następny cel dla danego ćwiczenia. Ciągłe tempo GS i cele na okno są rozpatrywane osobno. Wynik obwodu lub pojedyncza niedokładna detekcja nie wyznaczają nowego tempa bazowego.
- Ustawienia `policy` w zakładce **Rules** zmieniają te wartości. To parametry programowania. Nie wyznaczają medycznych granic bezpieczeństwa. Ostateczny wybór ciężaru i stopień gotowości pozostają po stronie ćwiczącego.

### Starsze nazwy i dwa pliki YAML

W **Profile → Exercises → Match older exercise names** można doprecyzować stare etykiety, opcjonalnie według tytułu sesji i zapisanego ciężaru. Pierwsze pasujące mapowanie wygrywa. Dla pary zaznacz **Per bell** tylko wtedy, gdy stara wartość dotyczyła jednej kuli. Niejednoznaczne etykiety bez potwierdzenia mogą wskazać wspólny wzorzec, ale nie stają się podstawą do wyznaczania ciężaru lub tempa.

**Export** tworzy profil. **Export with estimates** dodaje rozpoznane liczby sesji i wybrane mediany obciążeń. Pozwala to przenieść wskazówki do innej instalacji bez dziennika. Profil zawiera preferencje i dane treningowe, więc należy zachować go dla siebie. W profilu mogą być też prywatne pomiary i notatki z przeglądów zakresu ruchu. Przykład poniżej używa domyślnej biblioteki.

```yaml
version: 1
since: '2026-01-01'
progression: return
minutes: 45
maxIncreasePercent: 10
sessionsPerWeek: 3
warmupMinutes: 12
rangeMinutes: 9
weeklyHoldSeconds: 360
priorityLift: snatch
mobilityArea: overhead
goal: auto
scale: base
firstSide: left
singles: [6, 8, 10, 12, 14, 16]
pairs: [8, 12]
equipment: [band]
preferred: [press]
excluded: []
unavailableFormats: []
references:
  - { id: press, kg: 12, limit: 14, reps: 4 }
  - { id: snatch, rpm: 12 }
aliases:
  - { label: 'Wyciskanie jednorącz', movement: press }
exploration: 0.6
variantLoads: false
mix: { sport: 0.6, strength: 0.5, conditioning: 0.3 }
```

**Export rules** tworzy sam zestaw reguł. Wklej go w **Rules** i wybierz **Validate rules**. Po zapisaniu profil ma własną kopię reguł. Sprawdź późniejsze aktualizacje biblioteki przed użyciem **Load standard rules**, bo przywrócenie domyślnych reguł zastępuje także dodane definicje. Najpierw wyeksportuj własny profil.

**YAML** na ekranie treningu tworzy dokument uruchamiany przez timer. Nie zawiera danych o poprzednich sesjach ani listy sprzętu. Pole `weight` zapisuje łączny ciężar, więc dla dwóch kul po 12 kg w planie będzie `bells: 2` i `weight: 24`. Pola `plannedReps` oraz `targetRpm` opisują polecenia. Wykonanie jest zapisywane oddzielnie w podsumowaniu.

## Własne reguły

[Definicje ruchów](../src/lib/wod/movements.json), [formaty](../src/lib/wod/formats.json), [cele i ustawienia](../src/lib/wod/presets.json), [programowanie przygotowania, bojów i mobilności](../src/lib/wod/coaching.json) oraz [schemat walidacji](../src/lib/wod/model.ts) pokazują wszystkie pola.

- `movements` opisuje role, wzorce, sprzęt, liczbę kul i strony. `both` używa jednego wspólnego okna, `alternate` rozwija dwie strony w dwóch kolejnych oknach, `switch` dzieli cel równo w jednym oknie, a przy braku `reps` sygnalizuje połowę czasu na zmianę strony. W jednostronnym przytrzymaniu z `range.sideCue` nowe sekwencje prowadzone tworzą osobne odcinki. Wskazówka może zawierać `{side}`, w miejsce którego timer otrzyma `left` lub `right`. Zachowany WOD z jednym odcinkiem wciąż korzysta z `cue`. Ruch bez `reps` jest zadaniem czasowym. `loadFrom` wskazuje pojedynczy bliski wariant o tej samej liczbie kul.
- `formats` zawiera styl, czasy pracy i przerw w sekundach, zakres cykli, liczbę stacji i modyfikatory. `pace` korzysta z rytmu, `clock` narzuca kolejne okna bez osobnej przerwy, `sets` pozwala na jawny odpoczynek, `flow` służy do sekwencji ruchowych, `amrap` i `task` mają jeden zegar dla obwodu.
- Opcjonalne `coaching` zawiera role i wskazówki rodzin ruchów, listy prób ruchowych, obszary mobilności, ich pozycje przygotowawcze i warunki sprawdzianu. `family` łączy ruch z rodziną. `prepare` określa część rozgrzewki, `rehearses` wskazuje przygotowywane ruchy główne, `approach` dodatkową próbę, a `range` przypisuje obszar i metodę `hold` lub `control`. Nazwij każdą próbę osobnym identyfikatorem.
- `sequence: warmup` i `sequence: range` rozwijają poszczególne ćwiczenia na odcinki z własnymi czasami i powtórzeniami kroku. Timer otrzymuje zwykłe serie, więc potrafi uruchomić plan bez reguł generatora. `perArm: true` dla jednostronnego formatu tempa zleca osobny odcinek na każdą rękę.
- `repWave` definiuje względne rozmiary szczebli. Przykładowo `[1, 2, 3]` i szczyt 6 dają 2, 4 i 6. Przy niskiej liczbie powtórzeń dwa szczeble mogą się zrównać, zwłaszcza gdy potrzebny jest podział na strony.
- `complex` w ruchu to kroki z `id` i `reps`. W sekwencji z obiema rękami `first` i `second` odnoszą się do wybranej strony początkowej. Obie strony muszą mieć równy udział, a wszystkie kroki tę samą liczbę kul. Taki ruch wymaga formatu z `complex: true`.
- `goals` wyznacza kolejność bloków, ich względny udział w czasie, opcjonalność i przerwy. `priority: 0` zostawia cel do ręcznego wyboru. `progressions` definiuje kolejne etapy, `scales` warianty, `readiness` gotowość, a `policy` okna czasowe i wagi wyboru.

Identyfikatory są trwałe. Gdy zmieniasz ćwiczenie na inny ruch lub zmieniasz liczbę odważników, utwórz nową definicję. Pozostawienie starego identyfikatora mogłoby połączyć wyniki dwóch odmiennych zadań.
