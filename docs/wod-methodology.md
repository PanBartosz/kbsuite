# Jak programować WOD pod kettlebell sport

[Rozwinięcie analizy](wod-programming.md) porównuje materiały Vasileva i program *Bogatyr Rising* z badaniami nad GS, rozgrzewką, siłą, zakresem ruchu i powrotem po przerwie. Zawiera też jawne założenia algorytmu oraz wyniki testów wielotygodniowych. [Instrukcja aplikacji](wod.md) pokazuje ustawienia dostępne w edytorze.

## Pytanie i zakres

Jak ułożyć pojedynczą sesję, która rozwija wybraną cechę, mieści się w czasie, odpowiada na wykonany trening i nadal nadaje się do wspólnego wykonania przez dwie osoby o różnych możliwościach?

To przegląd ukierunkowany na decyzje w generatorze. Przeszukano materiały trenerskie CrossFit, regulaminy WKSF i IKMF, podręczniki i praktykę trenerów GS, publikacje indeksowane przez PubMed oraz pełne teksty dostępne przez PMC i repozytoria uczelniane. Szukano też pod hasłami *girevoy sport*, *гиревой спорт*, *long cycle*, *kettlebell snatch*, *functional fitness*, *HIFT*, *volume matched*, *pacing*, *autoregulation*, *detraining* i *transition periods*. Wnioski z porównania formatów mają pierwszeństwo przed opisem jednego WOD-u. Przy zaleceniach ogólnych większą wagę przypisano przeglądom systematycznym. To synteza narracyjna. Nie przeprowadzano własnej metaanalizy.

W tekście rozróżniamy trzy rodzaje informacji.

- Regulamin definiuje zaliczony ruch i warunki konkurencji.
- Badanie opisuje odpowiedź na konkretną interwencję w konkretnej grupie. Krótkotrwała odpowiedź organizmu nie wystarcza do ustalenia optymalnego planu na sezon.
- Decyzja programistyczna określa, jak skorzystać z niepełnych danych. Konkretne współczynniki, progi, wagi rankingu i domyślne czasy są edytowalnymi założeniami produktu. Żadna publikacja nie waliduje tego generatora ani nie dostarcza indywidualnej recepty na ciężar.

## 1. Co właściwie zmienia WOD

W [szablonie Glassmana](https://library.crossfit.com/free/pdf/06_03_CF_Template.pdf) zmienność mieści się w strukturze. Podział na pracę monostrukturalną, gimnastykę i obciążenie zewnętrzne pomaga sprawdzić, co było zaniedbywane. W GS sam ten podział jest za mało czuły. Rwanie, wyciskanie i spacer walizkowy należą do jednej kategorii sprzętowej, a konkurują o różne zasoby. Rwanie i spacer łączy chwyt, rwanie i press łączy praca nad głową. Dwa różne napisy na tablicy mogą dać bardzo podobne obciążenie.

[Programming Basics, część 1](https://www.crossfit.com/pro-coach/programming-basics-part-1) i [część 2](https://www.crossfit.com/pro-coach/programming-basics-part-2) proponują przegląd zmienności w skali kilku sesji. Z tego wynika kolejność wyboru. Najpierw definiujemy cel i element, którego nie chcemy stracić. Potem wybieramy układ pracy i przerw. Na końcu dobieramy ruchy, objętość i ciężar. Warianty porównujemy po tym, co rzeczywiście zrobi zawodnik.

W [Level 2 Training Guide, Program Design and Scaling](https://library.crossfit.com/free/pdf/CFJ_English_L2_TrainingGuide.pdf#page=52) oraz [Hitting the Stimulus](https://www.crossfit.com/essentials/crossfit-hitting-the-stimulus) punktem odniesienia są m.in. czas, wzorzec, trudność, obciążenie i objętość. Jeśli celem jest wyciskanie bez wybicia, ciężar można obniżyć, dać mniej powtórzeń albo zapewnić więcej odpoczynku. Zamiana na jerk zmieniłaby przedmiot ćwiczenia. Dozwolona podmiana zależy więc od funkcji ruchu w bloku. Priorytet daje się zmienić jawnie.

| Format | Co jest narzucone | Co warto rejestrować | Typowa pułapka |
| --- | --- | --- | --- |
| EMOM / E2MOM | Początek kolejnego zadania | Powtórzenia w oknie i zapas czasu | Uznanie całej minuty za minutę pracy ciągłej |
| Odcinki w tempie GS | Czas ruchu, rytm i osobna przerwa | Poprawne powtórzenia, spadek tempa i jakość końcówki | Pominięcie przerwy albo zaliczenie minutówki jako próby startowej |
| Powtórzenia dłuższych serii | Czas serii i odpoczynek przed następną | Równość tempa między seriami | Podnoszenie naraz ciężaru, tempa i czasu |
| Drabina czasu | Kolejne długości odcinków | Tempo w każdym szczeblu | Liczenie wszystkich szczebli po tyle samo powtórzeń |
| Obwód stacyjny | Kolejność, czas lub limit zadań i zmiana stanowiska | Praca na każdej stacji | Cztery różne ćwiczenia kończące się jednocześnie zmęczeniem chwytu |
| AMRAP | Łączny czas | Pełne obwody oraz część kolejnego | Udawanie, że timer zna długość każdego obwodu |
| Rounds for time z limitem | Praca do zrobienia i limit czasu | Faktyczny czas lub część ukończona przed limitem | Zapisanie limitu jako wyniku ukończonego zadania |

**Znaczenie przerwy.** W [porównaniu EMOM i RFT przy tej samej objętości](https://pmc.ncbi.nlm.nih.gov/articles/PMC11850382/) RFT wywołał większą odpowiedź metaboliczną, krążeniową i percepcyjną. Nie da się przeliczyć EMOM na wyścig na czas samym usunięciem przerw. [Porównanie AMRAP, EMOM i FOR TIME](https://pubmed.ncbi.nlm.nih.gov/38505710/) wskazuje też na różnice prędkości ruchu. Czas, ćwiczenia i warunki doświadczenia ograniczają możliwość przeniesienia tych wyników na inne WOD-y. [Przegląd 68 prac o CrossFit](https://pubmed.ncbi.nlm.nih.gov/39300545/) pokazuje, jak bardzo obciążenie zależy od konkretnego zestawu. Dlatego nie wyprowadzamy uniwersalnej przerwy regeneracyjnej z samej etykiety formatu.

**Pomiar.** [Przegląd metod kwantyfikacji CrossFit](https://pmc.ncbi.nlm.nih.gov/articles/PMC9613943/) opisuje trudności z porównywaniem pracy wielomodalnej. Dwie sesje o równym tonażu mogą różnić się drogą odważnika, rozkładem odpoczynku i wymaganiem technicznym. Sekundy podporu, oddechy i dystans chodu nie są powtórzeniami. Ocena podobieństwa ruchu, odnotowane powtórzenia i odczuwalny wysiłek pozostają osobnymi sygnałami.

## 2. Czego wymaga GS

[Przepisy WKSF, pkt 11](https://wksf.site/wp-content/uploads/2024/12/WKSF-Rules-English-2023-2027-UPDATE.pdf#page=15) definiują m.in. zatrzymanie w pozycji końcowej, konieczność wykonania zarzutu w każdym cyklu w long cycle oraz zasady zmiany ręki w rwaniu. [Przykładowy regulamin zawodów WKSF](https://wksf.site/wp-content/uploads/2026/01/2026-WKSF-Online-Open-Cup-Africa-Application-1-1.pdf#page=3) rozróżnia OALC i konkurencje z różnymi liczbami zmian. W [pentathlonie IKMF](https://www.ikmf-world.com/disciplines/ikmf-pentathlon/) obowiązuje inny układ pięciu konkurencji z limitami, sześciominutowymi seriami, pięciominutowymi przerwami i możliwością wielokrotnej zmiany ręki. Miniobwód inspirowany konkurencją nie jest wynikiem z oficjalnego pentathlonu.

W praktyce rozdzielamy OALC od LC z dwiema kulami, strict press od push press i jerk, half snatch od snatch, a przełożenie w połowie od osobnych serii lewej i prawej. Zapis 24 kg przy dwóch odważnikach musi określać jednostkę. W nowych treningach kg w polu `weight` to obciążenie całego ruchu. Pole `bells` służy do pokazania masy jednej sztuki. W starych zapisach o nieustalonej konwencji najlepiej potwierdzić wariant w profilu lub pominąć ciężar.

W [podręczniku Ghirisport, część poświęcona metodom treningowym](https://ghirisport.it/wp-content/uploads/2025/01/Manual-for-Instructors-Trainers-2.pdf#page=26) rozróżniono pracę równomierną, zmienną, interwałową, powtórzeniową i startową. [Brittany van Schravendijk](https://www.kbfitbritt.com/blog/all/kettlebell-sport-programming-guidelines) oraz [opis praktyki w Kettlebell Kings](https://www.kettlebellkings.com/blogs/default-blog/training-for-kettlebell-sport-kettlebell-sport-program-design-basics) pokazują, jak manipulować czasem, tempem i ciężarem. Termin „powtórzeniowa” bywa używany do odcinków różnej długości. Generator zapisuje konkretne sekundy, liczbę odcinków i odpoczynek, dzięki czemu nazwa nie musi rozstrzygać tej różnicy.

- **Rytm i technika.** Krótsze serie dają wiele okazji do rozpoczęcia w powtarzalny sposób. Celem jest odtworzenie rytmu i stabilnej fiksacji. Ostatnie powtórzenia zachowują standard pierwszych.
- **Wytrzymałość specyficzna.** Przy utrzymanym ciężarze i tempie wydłużenie odcinka zmniejsza udział przerw. Nie należy jednocześnie zwiększać tempa i skracać odpoczynku tylko dlatego, że suma powtórzeń była osiągalna.
- **Zmiana ręki.** Cel parzysty w odcinku z jednym przełożeniem daje równą pracę stron. W odcinkach jednostronnych naprzemiennych para odcinków stanowi pełną rundę. Zmiany w trakcie treningu nie udają sędziowania zawodów.
- **Próba kontrolna.** Przypisanie jej do sesji wymaga intencji. Nie wyprowadza się dzisiejszego tempa na dziesięć minut z najlepszego wyniku jednominutowego ani z EMOM-u o tej samej sumie minut.

W [badaniu sześciominutowego rwania](https://pmc.ncbi.nlm.nih.gov/articles/PMC5374970/) 12 trenujących mężczyzn wykonywało próbę z 24 kg. Siła przykładana do odważnika zmieniała się w trakcie serii, spadała też siła chwytu. W [badaniu długiego cyklu](https://pure.rug.nl/ws/portalfiles/portal/1163724036/2060-article-p242.pdf) 13 zawodników wykonywało dziesięciominutową serię z dwiema kulami, a kolejnych 13 stanowiło grupę kontrolną. Część parametrów pozostawała podwyższona po 15 minutach. Brak randomizacji, małe grupy i konkretne warianty ćwiczeń ograniczają wnioski. Stąd dwie praktyczne decyzje. Chwyt liczy się przy doborze akcesoriów po GS. Wyniku LC z dwiema kulami nie przenosimy na OALC. [Przegląd badań nad kettlami](https://link.springer.com/article/10.1186/s13102-019-0130-z) dodatkowo pokazuje ograniczenia długookresowych danych interwencyjnych, zwłaszcza w zastosowaniach klinicznych.

## 3. Siła, wydolność i mobilność w jednej sesji

### Kolejność

[Stanowisko ACSM o treningu oporowym](https://pubmed.ncbi.nlm.nih.gov/41843416/) szuka zmiennych, które pomagają zmaksymalizować różne efekty u zdrowych dorosłych. Dla siły znaczenie ma m.in. odpowiednie obciążenie i umieszczenie ćwiczenia wcześnie. [Metaanaliza kolejności siły i wydolności](https://pubmed.ncbi.nlm.nih.gov/28917030/) wykazała korzyść kolejności siła → wytrzymałość dla dynamicznej siły kończyn dolnych. Nie jest to bezpośredni dowód dotyczący jednostronnego wyciskania ani GS.

Wniosek dla programu jest warunkowy. W sesji siłowej najpierw przygotuj ruch i wykonaj wyciskanie z zapasem. GS zajmuje wtedy miejsce łatwiejszego bloku technicznego. W sesji tempa najpierw zabezpiecz pracę specyficzną. Jeśli odcinki są wymagające, jako dodatek lepiej wybrać ruch komplementarny. Trzy wymagające bloki nad głową pod trzema różnymi nazwami nie zapewniają różnorodności.

### Wyciskanie

[Metaanaliza Grgica i wsp.](https://pubmed.ncbi.nlm.nih.gov/33497853/) nie wykazuje konieczności dochodzenia do upadku w celu zyskania siły. [Przegląd odpoczynku między seriami](https://pubmed.ncbi.nlm.nih.gov/43194899/) wskazuje na niepewność oszacowań wpływu długości przerwy na 1RM. Dłuższy odstęp w generatorze daje przestrzeń na powtórzenie czystej serii. To wybór praktyczny, bez obietnicy, że konkretny interwał jest optymalny. Naprzemienne okna 60 s prawa i 60 s lewa oznaczają rozpoczęcie kolejnej serii tą samą ręką po 120 s. Faktyczna przerwa dla tej ręki jest krótsza o czas wykonania poprzedniej serii. Praca drugiej ręki wciąż obciąża cały organizm.

[Przegląd skal RIR](https://pubmed.ncbi.nlm.nih.gov/38563729/) uzasadnia wykorzystanie szacowanego zapasu powtórzeń do regulacji wysiłku. [Metaanaliza trafności takiej oceny](https://pubmed.ncbi.nlm.nih.gov/34542869/) opisuje spory rozrzut błędu. Zapas kilku czystych powtórzeń to instrukcja wykonania serii. RPE całej sesji jest inną miarą. Nie wyliczamy z niego maksymalnego ciężaru ani nie konwertujemy go mechanicznie na RIR odcinka.

### Przygotowanie ruchowe

[Przegląd dotyczący rozgrzewki górnej części ciała](https://pubmed.ncbi.nlm.nih.gov/25694615/) wskazuje na znaczenie przygotowania dynamicznego dla późniejszej pracy. W tej analizie zabrakło badań nad zapobieganiem urazom. [Behm i wsp.](https://pubmed.ncbi.nlm.nih.gov/26642915/) opisują zależność doraźnego wpływu rozciągania od techniki, czasu i tego, co dzieje się po rozciąganiu. [Metaanaliza treningu oporowego i zakresu ruchu](https://pubmed.ncbi.nlm.nih.gov/36622555/) potwierdza, że sama praca z obciążeniem może poprawiać zakres ruchu.

Generator łączy początkowy ruch o rosnącej intensywności z przygotowaniem konkretnych pozycji, próbami wzorca i sprawdzeniem lżejszego obciążenia. [Szczegóły doboru rozgrzewki](wod-programming.md#2-co-ma-osiągnąć-rozgrzewka) zależą m.in. od rodzaju boju, liczby odważników i kolejności zadań. Dłuższe przytrzymania mają osobne miejsce po pracy lub w oddzielnej sesji. [Analiza dawki mobilności](wod-programming.md#4-czy-45-sekund-rozciągania-ma-sens) wyjaśnia, dlaczego śledzimy czas na stronę i oddzielny sprawdzian. Zakres powinien być kontrolowany i komfortowy. Zawsze można wybrać wariant, który już się zna, wydłużyć przygotowanie lub przerwać sesję.

## 4. Powrót po przerwie i adaptacja

[Wspólne stanowisko CSCCa i NSCA](https://www.nsca.com/about-us/position-statements/safe-return-to-training/) zaleca szczególną kontrolę objętości, intensywności i stosunku pracy do odpoczynku w okresach przejściowych. [Właściwy dokument](https://www.nsca.com/contentassets/202023e9d6c440dab582d9d87c0f3729/cscca_and_nsca_joint_consensus_guidelines_for.1.pdf) dotyczy przede wszystkim sportu akademickiego w USA. Nie kopiujemy określonych tam procentów na trening GS. [Metaanaliza przerwy w treningu siłowym](https://pubmed.ncbi.nlm.nih.gov/23347054/) i [przegląd zmian pułapu tlenowego](https://pubmed.ncbi.nlm.nih.gov/36017396/) opisują różne składowe dyspozycji. Archiwalna zdolność do wykonania ciężkiego singla nie mówi, ile minut pracy ciągłej należy zaprogramować po powrocie.

1. Przerwa w dzienniku może oznaczać brak zapisów. Użytkownik potwierdza tryb powrotu. Pierwsze propozycje ograniczają obciążenie i zagęszczenie pracy. Niewykorzystany czas wolno zostawić wolny.
2. Postęp zależy od wykonanych sesji po wybranej dacie i informacji zwrotnej. Sam upływ dni, otwarcie timera, przebudowanie WOD-u lub zaplanowanie kolejnych dni nie są wynikiem treningu.
3. Ciężar, rytm i długość serii mają odrębne punkty odniesienia. Przy braku wiarygodnych danych zaczynamy od łatwiejszej pracy i prosimy o weryfikację w rozgrzewce. Zbyt ciężki najlżejszy dostępny odważnik nie staje się automatycznie poprawną propozycją tylko dlatego, że leży na półce.
4. Subiektywnie ciężkie wykonanie, nieosiągnięty cel i niska gotowość uzasadniają utrzymanie albo obniżenie dawki. Kolejne udane ekspozycje dają podstawę, by wrócić do tempa lub objętości. Większy ciężar nie jest nagrodą za samo odhaczenie zadania.
5. Intencja i wynik pozostają rozdzielone. Ocena RPE jest dobrowolna. W [badaniu sRPE w HIFT](https://pubmed.ncbi.nlm.nih.gov/30134535/) 25 osób obserwowano przez sześć tygodni. Przydatności miary na poziomie grup towarzyszyły trudności z odtwarzaniem względnego wysiłku. Pusta ocena nie oznacza zera. Generator nie wylicza „ryzyka urazu” z ilorazu obciążenia ostrego i przewlekłego. [Analiza ograniczeń ACWR](https://pubmed.ncbi.nlm.nih.gov/32502973/) tłumaczy problemy z taką interpretacją.

## 5. Zastosowanie w praktyce

Poniższe przykłady pokazują relacje między decyzjami. Liczby ilustrują rachunek. Każdy punkt odniesienia należy ustalić indywidualnie.

- **Rwanie w rytmie.** Przy 12 poprawnych powtórzeniach na minutę odcinek 90 s oznacza 18 sztuk. Przy jednym przełożeniu można zrobić po 9 na stronę. Na krótszej drabinie 120, 90 i 60 s otrzymamy odpowiednio 24, 18 i 12. Przy słabszej gotowości można zdjąć szczebel albo zmniejszyć rytm, zachowując przerwy.
- **Siła na zmianę stron.** Cztery pełne rundy po trzy wyciśnięcia na stronę oznaczają 24 wyciśnięcia. Przy braku kolejnego ciężaru na półce manipulujemy liczbą powtórzeń lub rund. Gdy problemem jest technika, łatwiejszym wariantem może być mniejszy ciężar przy tej samej długości okna.
- **Ten sam zegar dla dwóch osób.** Obie osoby wykonują ruch w tym samym oknie. Odbiorca może dostać szablon bez kg i wybrać własne obciążenia. Wynik jednej osoby nie aktualizuje historii drugiej. Zmiana liczby kul wymaga jawnego wyboru innego wariantu.
- **Mało czasu.** Najpierw zabezpiecz przygotowanie i blok główny. Ogranicz liczbę pełnych rund lub usuń opcjonalny dodatek. Nie zamieniaj zaplanowanej przerwy w kolejną serię na zmęczonym chwycie.
- **Nowy tydzień.** Długie serie z fiksacją wczoraj i kolejny planowany akcent jutro przemawiają za innym wzorcem dzisiaj. Plan na jutro jest sygnałem do rozłożenia obciążeń. Nie dostarcza danych o możliwościach zawodnika.

Własne programy długoterminowe, w tym DEP Total Work, mają osobną logikę progresji. WOD może wypełniać przestrzeń między wpisami w planerze. Generator nie przesuwa dni programu i nie zamienia treningu pomocniczego w nowy wynik testu DEP.
