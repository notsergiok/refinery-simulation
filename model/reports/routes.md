# Установки и материальные связи

Сформировано командой `node model/cli.mjs report`. Коэффициенты указаны в тоннах среды на тонну основного сырья. Номер шага означает первое появление всех необходимых сортов. Запасы и расходы в этом отчёте не распределяются.

## Охват

Автономный расчёт сравнивает точные обозначения сортов. В симуляторе отдельно проверяются [альтернативные назначения на конкретных входах](../../docs/feed-register.md), где исходная партия может поступить под другим обозначением.

Число сопоставленных исполнений — 62, число сортов — 118. Из 3844 упорядоченных пар вариантов 429 имеют общий сорт между выходом и входом. Всего найдено 442 направленных связей с учётом сорта. Совпадение одного сорта у одной пары учитывается один раз. Совпадение выхода и входа одного типа относится к двум его экземплярам либо к отдельно спроектированному рециклу.

Базовые поступления положительного расхода — Серная кислота для алкилирования `acidMakeup`, Технологический воздух `air`, Свежий катализатор гидрокрекинга `catalystMakeup`, Щелочной раствор электролизёра `caustic`, Нефть сырая `crude`, Деминерализованная вода `deminWater`, Деэмульгатор ЭЛОУ `demulsifier`, Пакет присадок для ДТ `dieselAdditive`, Водород `hydrogen`, Регенерированный аминовый раствор `leanAmine`, Природный газ (метановая основа) `methane`, Технологический пар `steam`, Промывная вода `water`.

При этих поступлениях число достижимых установок при пуске с пустыми запасами составляет 50 из 62. Число доступных сортов с учётом поставок — 93. Поставленный сорт может быть доступен уже на шаге 0.

Альтернативная граница даёт доступ к 62 установкам и 117 сортам. Дополнительные поступления — Уголь для газификации и ожижения `coal`, Дисперсный катализатор гидрогенизации угля `coalCatalyst`, Этанол `ethanol`, Растительные масла и животные жиры `lipidFeed`, Метанол `methanol`, Масляный вакуумный погон `oilDistillate`, Подготовленные отходы ПЭ и ПП `polyolefinWaste`.

Дополнительно обеспечены установки `card:3.05:raffinate`, `card:3.06`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.10`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.05`, `card:6.06`.

### Первые обеспеченные ступени

| Шаг | Впервые готовы все подачи у установок | Новые сорта |
|---:|---|---|
| 1 | `card:1.01`, `card:6.07` | Дренаж ЭЛОУ `brine`, Обессоленная нефть `desalted`, Кислород `oxygen`, Минерализованный водный концентрат `saltConcentrate`, Нефтешлам `sludge`, Отработанный щелочной электролит `spentElectrolyte` |
| 2 | `card:1.02`, `card:5.09` | Атмосферный остаток `atmosphericResidue`, Концентрированный CO₂ `co2`, Дистилляты на гидроочистку `distillate`, Синтетический керосиновый компонент FT `ftKerosene`, Топливный газ `fuelGas`, Прямогонный керосин `kerosene`, Нафта на гидроочистку `naphtha`, Водный конденсат реакционных продуктов `reactionWater`, Кислая технологическая вода `sourWater`, Синтетический парафиновый газойль `syntheticGasOil`, Нестабильная прямогонная нафта `unstableNaphtha` |
| 3 | `card:1.03`, `card:2.01`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.08`, `card:2.09`, `card:2.11`, `card:4.09` | Сероводород на очистку `acidGas`, Обессеренный нефтяной остаток `deSulfurResidue`, Дымовые газы `flueGas`, Лёгкий газойль `lightGasOil`, Учитываемые потери `loss`, СУГ `lpg`, Сероводородсодержащий заводской газ `sourGas`, Кислый газ отпарки вод с аммиаком `stripperAcidGas`, Гидроочищенный дизельный компонент `sweetDiesel`, Гидроочищенный керосин `sweetKerosene`, Гидроочищенная нафта `sweetNaphtha`, Гудрон `vacuumResidue`, Вакуумный газойль `vgo`, Остаток висбрекинга `visResidue` |
| 4 | `card:1.04`, `card:1.05`, `card:1.08`, `card:2.06`, `card:2.07`, `card:2.10`, `card:2.12`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.05`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.10`, `card:5.02`, `card:5.04`, `card:5.06`, `card:6.08` | Инертный остаток технологического воздуха `airBallast`, Зола и шлак `ashSlag`, Окисленный битум `bitumen`, Судовое остаточное топливо `bunkerFuel`, Пропан-пропиленовая фракция FCC `c3OlefinCut`, Бутан-бутиленовая фракция FCC `c4OlefinCut`, Сжатый CO₂ на транспорт и хранение `capturedCO2`, Нефтяной кокс `coke`, Тяжёлый газойль коксования `cokerHeavy`, Гидроочищенное газойлевое сырьё FCC `fccFeed`, Тяжёлый каталитический газойль `fccHeavyOil`, Неочищенный бензин FCC `fccNaphtha`, Шламовый остаток FCC `fccSlurry`, Тяжёлая нафта `heavyNaphtha`, Дизельная фракция гидрокрекинга `hydroDiesel`, Изобутан `iButane`, Лёгкая нафта `lightNaphtha`, Нормальный бутан `nButane`, Пентановая фракция C₅+ `naturalGasoline`, Азот воздухоразделения `nitrogen`, Дымовые газы, обеднённые CO₂ `offGas`, Пропановая фракция `propane`, Насыщенный аминовый раствор `richAmine`, Водородсодержащий газ `richGas`, Водная сажевая суспензия газоочистки `sootSlurry`, Деградированный аминовый раствор `spentAmine`, Отработанный катализатор `spentCatalyst`, Возвратный конденсат пара `steamCondensate`, Элементарная сера `sulfur`, Гидроочищенный лёгкий газойль `sweetGasOil`, Синтез-газ после очистки `syngas`, Сырой кокс с остаточной влагой `wetCoke` |
| 5 | `card:1.07`, `card:2.02`, `card:2.07:cokerGasOil`, `card:2.10:amine`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.04`, `card:3.05`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.04:cokerGasOil`, `card:4.05:cokerGasOil`, `card:5.01`, `card:5.05` | Бензиновый алкилат `alkylate`, Деасфальтизат `deasphaltedOil`, Смесевое дизельное топливо `finishedDiesel`, Тяжёлые олигомеры `heavyOligomers`, Пар высокого давления `hpSteam`, Изомеризат `isomerate`, Олигомерный бензиновый компонент `oligomerGasoline`, Риформат `reformate`, Асфальт деасфальтизации `sdaPitch`, Отработанная серная кислота `spentAcid`, Очищенный бензин FCC `sweetFccNaphtha` |
| 6 | `card:1.06`, `card:3.08` | Рафинат экстракции ароматики `aromaticRaffinate`, Бензол `benzene`, Бензиновая смесь `gasoline`, Тяжёлая ароматическая фракция C₉+ `heavyAromatics`, Толуол `toluene`, Смесь ксилолов и этилбензола `xylenes` |

### Разрывы и рециклы

Выходы без внутреннего потребителя — Инертный остаток технологического воздуха `airBallast`, Ароматический экстракт масляного производства `aromaticExtract`, Рафинат экстракции ароматики `aromaticRaffinate`, Зола и шлак `ashSlag`, Авиационный компонент ATJ-SPK `atjJet`, Базовое масло `baseOil`, Бензол `benzene`, Окисленный битум `bitumen`, Дренаж ЭЛОУ `brine`, Судовое остаточное топливо `bunkerFuel`, Сжатый CO₂ на транспорт и хранение `capturedCO2`, Хлоридный сток промывки пиролизного масла `chlorideWastewater`, Концентрированный CO₂ `co2`, Нефтяной кокс `coke`, Обессеренный нефтяной остаток `deSulfurResidue`, Деасфальтизат `deasphaltedOil`, Тяжёлый каталитический газойль `fccHeavyOil`, Шламовый остаток FCC `fccSlurry`, Пыль и осадок фильтрации `filterDust`, Смесевое дизельное топливо `finishedDiesel`, Синтетический керосиновый компонент FT `ftKerosene`, Бензиновая смесь `gasoline`, Тяжёлая ароматическая фракция C₉+ `heavyAromatics`, Тяжёлые олигомеры `heavyOligomers`, Тяжёлый пиролизный воск `heavyWax`, Авиационный компонент HEFA-SPK `hefaJet`, Пар высокого давления `hpSteam`, Учитываемые потери `loss`, Метил-трет-бутиловый эфир (МТБЭ) `mtbe`, Пентановая фракция C₅+ `naturalGasoline`, Азот воздухоразделения `nitrogen`, Дымовые газы, обеднённые CO₂ `offGas`, Олигомерный бензиновый компонент `oligomerGasoline`, Парафиновый дизельный компонент HVO `paraffinicDiesel`, Углеродистый остаток пиролиза `polymerChar`, Тяжёлый остаток перегонки пиролизного масла `polymerPitch`, Водный конденсат реакционных продуктов `reactionWater`, Водородсодержащий газ `richGas`, Минерализованный водный концентрат `saltConcentrate`, Асфальт деасфальтизации `sdaPitch`, Гач депарафинизации `slackWax`, Нефтешлам `sludge`, Водная сажевая суспензия газоочистки `sootSlurry`, Отсев сортировки пластика `sortingReject`, Отработанная серная кислота `spentAcid`, Деградированный аминовый раствор `spentAmine`, Отработанный катализатор `spentCatalyst`, Отработанный щелочной электролит `spentElectrolyte`, Кислый газ отпарки вод с аммиаком `stripperAcidGas`, Элементарная сера `sulfur`, Гидроочищенный лёгкий газойль `sweetGasOil`, Синтетическая нефть из угля `syncrude`, Синтез-газ после очистки `syngas`, Синтетический парафиновый газойль `syntheticGasOil`, Толуол `toluene`, Очищенная фракция пиролизного масла `treatedPyroOil`, Сырой кокс с остаточной влагой `wetCoke`, Смесь ксилолов и этилбензола `xylenes`. Для каждого такого выхода требуется проверить сбыт, хранение или приём на утилизацию.

Обязательные входы без каталожного производителя и внешнего поступления — Уголь для газификации и ожижения `coal`, Дисперсный катализатор гидрогенизации угля `coalCatalyst`, Этанол `ethanol`, Растительные масла и животные жиры `lipidFeed`, Метанол `methanol`, Масляный вакуумный погон `oilDistillate`, Подготовленные отходы ПЭ и ПП `polyolefinWaste`.

Сорта без входов и выходов во всём каталоге — Депарафинизированное ДТ `diesel`.

В остаточном графе обязательных подач нет циклов, заблокированных по материалам.

При полностью отключённых внешних поставках и пустых запасах число запускаемых установок равно 0. Число циклически связанных компонент среди незапущенных установок равно 1. Компонента показывает взаимную зависимость сортов. Для проектирования отдельного контура нужно выбрать конкретные трубы и проверить остальные подачи.

Варианты в такой компоненте — `card:1.01`, `card:1.02`, `card:1.03`, `card:1.04`, `card:1.05`, `card:2.01`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:2.09`, `card:2.10`, `card:2.10:amine`, `card:2.11`, `card:2.12`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.04`, `card:3.05`, `card:3.05:raffinate`, `card:3.06`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.03`, `card:5.04`, `card:5.05`, `card:5.06`, `card:5.07`, `card:5.08`, `card:5.09`, `card:5.10`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.06`, `card:6.07`, `card:6.08`. Обязательные сорта вне компоненты — Серная кислота для алкилирования `acidMakeup`, Технологический воздух `air`, Свежий катализатор гидрокрекинга `catalystMakeup`, Щелочной раствор электролизёра `caustic`, Уголь для газификации и ожижения `coal`, Дисперсный катализатор гидрогенизации угля `coalCatalyst`, Нефть сырая `crude`, Деминерализованная вода `deminWater`, Деэмульгатор ЭЛОУ `demulsifier`, Этанол `ethanol`, Растительные масла и животные жиры `lipidFeed`, Природный газ (метановая основа) `methane`, Метанол `methanol`, Масляный вакуумный погон `oilDistillate`, Пиролизное масло полиолефинов `pyroOil`.

### Зависимость от одной внешней поставки

Каждая исходная поставка поочерёдно отключена. В таблице приведены все затронутые установки и сорта, включая отключённый сорт, когда его нельзя получить внутри.

| Отключённый сорт | Потерянные установки | Потерянные сорта |
|---|---|---|
| Серная кислота для алкилирования `acidMakeup` | `card:1.06`, `card:3.05` | `acidMakeup`, `alkylate`, `gasoline`, `spentAcid` |
| Технологический воздух `air` | `card:1.06`, `card:2.02`, `card:2.09`, `card:2.12`, `card:3.02`, `card:3.05`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.08`, `card:5.02`, `card:5.05`, `card:5.06`, `card:6.08` | `air`, `airBallast`, `alkylate`, `ashSlag`, `bitumen`, `c3OlefinCut`, `c4OlefinCut`, `capturedCO2`, `coke`, `fccHeavyOil`, `fccNaphtha`, `fccSlurry`, `flueGas`, `gasoline`, `heavyOligomers`, `hpSteam`, `nitrogen`, `offGas`, `oligomerGasoline`, `spentAcid`, `spentAmine`, `sulfur`, `sweetFccNaphtha` |
| Свежий катализатор гидрокрекинга `catalystMakeup` | `card:4.06` | `catalystMakeup`, `spentCatalyst` |
| Щелочной раствор электролизёра `caustic` | `card:5.04`, `card:5.09`, `card:6.07` | `caustic`, `ftKerosene`, `oxygen`, `sootSlurry`, `spentElectrolyte`, `syngas`, `syntheticGasOil` |
| Нефть сырая `crude` | `card:1.01`, `card:1.02`, `card:1.03`, `card:1.05`, `card:1.06`, `card:1.07`, `card:1.08`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:2.10`, `card:2.10:amine`, `card:3.04`, `card:3.05`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06` | `alkylate`, `ashSlag`, `atmosphericResidue`, `bitumen`, `brine`, `bunkerFuel`, `c3OlefinCut`, `c4OlefinCut`, `coke`, `cokerHeavy`, `crude`, `deSulfurResidue`, `deasphaltedOil`, `desalted`, `distillate`, `fccFeed`, `fccHeavyOil`, `fccNaphtha`, `fccSlurry`, `finishedDiesel`, `gasoline`, `heavyOligomers`, `hydroDiesel`, `iButane`, `kerosene`, `lightGasOil`, `nButane`, `nitrogen`, `oligomerGasoline`, `propane`, `richAmine`, `sdaPitch`, `sootSlurry`, `sourGas`, `spentAcid`, `spentCatalyst`, `sweetDiesel`, `sweetFccNaphtha`, `sweetGasOil`, `sweetKerosene`, `syngas`, `unstableNaphtha`, `vacuumResidue`, `vgo`, `visResidue`, `wetCoke` |
| Деминерализованная вода `deminWater` | `card:2.09`, `card:5.04`, `card:5.05`, `card:5.06` | `ashSlag`, `deminWater`, `hpSteam`, `nitrogen`, `sootSlurry`, `syngas` |
| Деэмульгатор ЭЛОУ `demulsifier` | `card:1.01`, `card:1.02`, `card:1.03`, `card:1.05`, `card:1.06`, `card:1.07`, `card:1.08`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:2.10`, `card:2.10:amine`, `card:3.04`, `card:3.05`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06` | `alkylate`, `ashSlag`, `atmosphericResidue`, `bitumen`, `brine`, `bunkerFuel`, `c3OlefinCut`, `c4OlefinCut`, `coke`, `cokerHeavy`, `deSulfurResidue`, `deasphaltedOil`, `demulsifier`, `desalted`, `distillate`, `fccFeed`, `fccHeavyOil`, `fccNaphtha`, `fccSlurry`, `finishedDiesel`, `gasoline`, `heavyOligomers`, `hydroDiesel`, `iButane`, `kerosene`, `lightGasOil`, `nButane`, `nitrogen`, `oligomerGasoline`, `propane`, `richAmine`, `sdaPitch`, `sootSlurry`, `sourGas`, `spentAcid`, `spentCatalyst`, `sweetDiesel`, `sweetFccNaphtha`, `sweetGasOil`, `sweetKerosene`, `syngas`, `unstableNaphtha`, `vacuumResidue`, `vgo`, `visResidue`, `wetCoke` |
| Пакет присадок для ДТ `dieselAdditive` | `card:1.07` | `dieselAdditive`, `finishedDiesel` |
| Водород `hydrogen` | — | — |
| Регенерированный аминовый раствор `leanAmine` | `card:2.10:amine`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:6.08` | `capturedCO2`, `leanAmine`, `offGas`, `richAmine`, `spentAmine` |
| Природный газ (метановая основа) `methane` | `card:2.09`, `card:5.09` | `ftKerosene`, `methane`, `syntheticGasOil` |
| Технологический пар `steam` | `card:1.02`, `card:1.03`, `card:1.04`, `card:1.05`, `card:1.06`, `card:1.07`, `card:1.08`, `card:2.01`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:2.09`, `card:2.10`, `card:2.10:amine`, `card:2.11`, `card:2.12`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.04`, `card:3.05`, `card:3.07`, `card:3.08`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.05`, `card:5.06`, `card:5.09`, `card:6.08` | `acidGas`, `airBallast`, `alkylate`, `aromaticRaffinate`, `ashSlag`, `atmosphericResidue`, `benzene`, `bitumen`, `bunkerFuel`, `c3OlefinCut`, `c4OlefinCut`, `capturedCO2`, `co2`, `coke`, `cokerHeavy`, `deSulfurResidue`, `deasphaltedOil`, `distillate`, `fccFeed`, `fccHeavyOil`, `fccNaphtha`, `fccSlurry`, `finishedDiesel`, `flueGas`, `ftKerosene`, `fuelGas`, `gasoline`, `heavyAromatics`, `heavyNaphtha`, `heavyOligomers`, `hpSteam`, `hydroDiesel`, `iButane`, `isomerate`, `kerosene`, `lightGasOil`, `lightNaphtha`, `loss`, `lpg`, `nButane`, `naphtha`, `naturalGasoline`, `nitrogen`, `offGas`, `oligomerGasoline`, `propane`, `reactionWater`, `reformate`, `richAmine`, `richGas`, `sdaPitch`, `sootSlurry`, `sourGas`, `sourWater`, `spentAcid`, `spentAmine`, `spentCatalyst`, `steam`, `steamCondensate`, `stripperAcidGas`, `sulfur`, `sweetDiesel`, `sweetFccNaphtha`, `sweetGasOil`, `sweetKerosene`, `sweetNaphtha`, `syngas`, `syntheticGasOil`, `toluene`, `unstableNaphtha`, `vacuumResidue`, `vgo`, `visResidue`, `wetCoke`, `xylenes` |
| Промывная вода `water` | `card:1.01`, `card:1.02`, `card:1.03`, `card:1.04`, `card:1.05`, `card:1.06`, `card:1.07`, `card:1.08`, `card:2.01`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:2.09`, `card:2.10`, `card:2.10:amine`, `card:2.11`, `card:2.12`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.04`, `card:3.05`, `card:3.07`, `card:3.08`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.05`, `card:5.06`, `card:5.09`, `card:6.07`, `card:6.08` | `acidGas`, `airBallast`, `alkylate`, `aromaticRaffinate`, `ashSlag`, `atmosphericResidue`, `benzene`, `bitumen`, `brine`, `bunkerFuel`, `c3OlefinCut`, `c4OlefinCut`, `capturedCO2`, `co2`, `coke`, `cokerHeavy`, `deSulfurResidue`, `deasphaltedOil`, `desalted`, `distillate`, `fccFeed`, `fccHeavyOil`, `fccNaphtha`, `fccSlurry`, `finishedDiesel`, `flueGas`, `ftKerosene`, `fuelGas`, `gasoline`, `heavyAromatics`, `heavyNaphtha`, `heavyOligomers`, `hpSteam`, `hydroDiesel`, `iButane`, `isomerate`, `kerosene`, `lightGasOil`, `lightNaphtha`, `loss`, `lpg`, `nButane`, `naphtha`, `naturalGasoline`, `nitrogen`, `offGas`, `oligomerGasoline`, `oxygen`, `propane`, `reactionWater`, `reformate`, `richAmine`, `richGas`, `saltConcentrate`, `sdaPitch`, `sludge`, `sootSlurry`, `sourGas`, `sourWater`, `spentAcid`, `spentAmine`, `spentCatalyst`, `spentElectrolyte`, `steamCondensate`, `stripperAcidGas`, `sulfur`, `sweetDiesel`, `sweetFccNaphtha`, `sweetGasOil`, `sweetKerosene`, `sweetNaphtha`, `syngas`, `syntheticGasOil`, `toluene`, `unstableNaphtha`, `vacuumResidue`, `vgo`, `visResidue`, `water`, `wetCoke`, `xylenes` |

## Все комбинации нафтяной подзадачи

Проверен выпуск бензола через гидроочистку нафты, разделение, альтернативные риформинги и выделение ароматики. Изомеризация включена как возможный потребитель побочной лёгкой нафты. Все остальные установки и поступления отключены. Каждая строка ниже соответствует отдельной конфигурации площадки.

Поставки Технологический воздух `air`, Водород `hydrogen`, Нафта на гидроочистку `naphtha` дают достижимый бензол в 6 из 64 конфигураций. Минимальные по включению составы — [`card:1.04`, `card:2.01`, `card:3.01`, `card:3.08`] или [`card:1.04`, `card:2.01`, `card:3.02`, `card:3.08`].

Поставки Водород `hydrogen`, Нафта на гидроочистку `naphtha` дают достижимый бензол в 4 из 64 конфигураций. Минимальные по включению составы — [`card:1.04`, `card:2.01`, `card:3.01`, `card:3.08`].

Поставки Технологический воздух `air`, Нафта на гидроочистку `naphtha` дают достижимый бензол в 0 из 64 конфигураций. Минимальные по включению составы — отсутствуют.

| Установленные варианты | `air` + `hydrogen` + `naphtha` | `hydrogen` + `naphtha` | `air` + `naphtha` |
|---|---|---|---|
| — | нет | нет | нет |
| `card:1.04` | нет | нет | нет |
| `card:2.01` | нет | нет | нет |
| `card:1.04`, `card:2.01` | нет | нет | нет |
| `card:3.01` | нет | нет | нет |
| `card:1.04`, `card:3.01` | нет | нет | нет |
| `card:2.01`, `card:3.01` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01` | нет | нет | нет |
| `card:3.02` | нет | нет | нет |
| `card:1.04`, `card:3.02` | нет | нет | нет |
| `card:2.01`, `card:3.02` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.02` | нет | нет | нет |
| `card:3.01`, `card:3.02` | нет | нет | нет |
| `card:1.04`, `card:3.01`, `card:3.02` | нет | нет | нет |
| `card:2.01`, `card:3.01`, `card:3.02` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01`, `card:3.02` | нет | нет | нет |
| `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:3.03` | нет | нет | нет |
| `card:2.01`, `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.03` | нет | нет | нет |
| `card:3.01`, `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:3.01`, `card:3.03` | нет | нет | нет |
| `card:2.01`, `card:3.01`, `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01`, `card:3.03` | нет | нет | нет |
| `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:2.01`, `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:3.01`, `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:3.01`, `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:2.01`, `card:3.01`, `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01`, `card:3.02`, `card:3.03` | нет | нет | нет |
| `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.08` | нет | нет | нет |
| `card:3.01`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.01`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.01`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01`, `card:3.08` | да | да | нет |
| `card:3.02`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.02`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.02`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.02`, `card:3.08` | да | нет | нет |
| `card:3.01`, `card:3.02`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.01`, `card:3.02`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.01`, `card:3.02`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01`, `card:3.02`, `card:3.08` | да | да | нет |
| `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:3.01`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.01`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.01`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01`, `card:3.03`, `card:3.08` | да | да | нет |
| `card:3.02`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.02`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.02`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.02`, `card:3.03`, `card:3.08` | да | нет | нет |
| `card:3.01`, `card:3.02`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:2.01`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.08` | нет | нет | нет |
| `card:1.04`, `card:2.01`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.08` | да | да | нет |

## Что подключать к каждой установке

В строках входов перечислены все каталожные источники данного сорта, в строках выходов — все потребители. Каждый предложенный получатель требует и остальные свои подачи. Идентификаторы соответствуют отдельным вариантам каталога. Базовая достижимость указана отдельно от совместимости сортов.

### card:1.01 · ЭЛОУ. Обезвоживание и обессоливание нефти

Все сорта доступны на шаге 1.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Нефть сырая `crude` | 1 | внешняя поставка |
| Подача | Деэмульгатор ЭЛОУ `demulsifier` | 0,00005 | внешняя поставка |
| Подача | Промывная вода `water` | 0,05 | внешняя поставка, `card:2.11` |
| Выпуск | Дренаж ЭЛОУ `brine` | 0,05015 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Обессоленная нефть `desalted` | 0,9996 | `card:1.02` |
| Выпуск | Нефтешлам `sludge` | 0,0003 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта потеряют подачу установки `card:1.02`, `card:1.03`, `card:1.05`, `card:1.06`, `card:1.07`, `card:1.08`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:2.10`, `card:2.10:amine`, `card:3.04`, `card:3.05`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06`. При отключении перестанут быть достижимыми сорта Бензиновый алкилат `alkylate`, Зола и шлак `ashSlag`, Атмосферный остаток `atmosphericResidue`, Окисленный битум `bitumen`, Дренаж ЭЛОУ `brine`, Судовое остаточное топливо `bunkerFuel`, Пропан-пропиленовая фракция FCC `c3OlefinCut`, Бутан-бутиленовая фракция FCC `c4OlefinCut`, Нефтяной кокс `coke`, Тяжёлый газойль коксования `cokerHeavy`, Обессеренный нефтяной остаток `deSulfurResidue`, Деасфальтизат `deasphaltedOil`, Обессоленная нефть `desalted`, Дистилляты на гидроочистку `distillate`, Гидроочищенное газойлевое сырьё FCC `fccFeed`, Тяжёлый каталитический газойль `fccHeavyOil`, Неочищенный бензин FCC `fccNaphtha`, Шламовый остаток FCC `fccSlurry`, Смесевое дизельное топливо `finishedDiesel`, Бензиновая смесь `gasoline`, Тяжёлые олигомеры `heavyOligomers`, Дизельная фракция гидрокрекинга `hydroDiesel`, Изобутан `iButane`, Прямогонный керосин `kerosene`, Лёгкий газойль `lightGasOil`, Нормальный бутан `nButane`, Азот воздухоразделения `nitrogen`, Олигомерный бензиновый компонент `oligomerGasoline`, Пропановая фракция `propane`, Насыщенный аминовый раствор `richAmine`, Асфальт деасфальтизации `sdaPitch`, Водная сажевая суспензия газоочистки `sootSlurry`, Сероводородсодержащий заводской газ `sourGas`, Отработанная серная кислота `spentAcid`, Отработанный катализатор `spentCatalyst`, Гидроочищенный дизельный компонент `sweetDiesel`, Очищенный бензин FCC `sweetFccNaphtha`, Гидроочищенный лёгкий газойль `sweetGasOil`, Гидроочищенный керосин `sweetKerosene`, Синтез-газ после очистки `syngas`, Нестабильная прямогонная нафта `unstableNaphtha`, Гудрон `vacuumResidue`, Вакуумный газойль `vgo`, Остаток висбрекинга `visResidue`, Сырой кокс с остаточной влагой `wetCoke`.

### card:1.02 · АТ. Атмосферная перегонка нефти

Все сорта доступны на шаге 2.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Обессоленная нефть `desalted` | 1 | `card:1.01` |
| Подача | Технологический пар `steam` | 0,01 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Атмосферный остаток `atmosphericResidue` | 0,507 | `card:1.03`, `card:1.08`, `card:2.08`, `card:4.02`, `card:4.09` |
| Выпуск | Дистилляты на гидроочистку `distillate` | 0,223 | `card:2.04`, `card:2.05`, `card:4.10`, `card:6.02` |
| Выпуск | Прямогонный керосин `kerosene` | 0,078 | `card:2.03`, `card:2.05` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,01 | `card:2.11` |
| Выпуск | Нестабильная прямогонная нафта `unstableNaphtha` | 0,192 | `card:1.05` |

При отключении варианта потеряют подачу установки `card:1.03`, `card:1.05`, `card:1.06`, `card:1.07`, `card:1.08`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:2.10`, `card:2.10:amine`, `card:3.04`, `card:3.05`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06`. При отключении перестанут быть достижимыми сорта Бензиновый алкилат `alkylate`, Зола и шлак `ashSlag`, Атмосферный остаток `atmosphericResidue`, Окисленный битум `bitumen`, Судовое остаточное топливо `bunkerFuel`, Пропан-пропиленовая фракция FCC `c3OlefinCut`, Бутан-бутиленовая фракция FCC `c4OlefinCut`, Нефтяной кокс `coke`, Тяжёлый газойль коксования `cokerHeavy`, Обессеренный нефтяной остаток `deSulfurResidue`, Деасфальтизат `deasphaltedOil`, Дистилляты на гидроочистку `distillate`, Гидроочищенное газойлевое сырьё FCC `fccFeed`, Тяжёлый каталитический газойль `fccHeavyOil`, Неочищенный бензин FCC `fccNaphtha`, Шламовый остаток FCC `fccSlurry`, Смесевое дизельное топливо `finishedDiesel`, Бензиновая смесь `gasoline`, Тяжёлые олигомеры `heavyOligomers`, Дизельная фракция гидрокрекинга `hydroDiesel`, Изобутан `iButane`, Прямогонный керосин `kerosene`, Лёгкий газойль `lightGasOil`, Нормальный бутан `nButane`, Азот воздухоразделения `nitrogen`, Олигомерный бензиновый компонент `oligomerGasoline`, Пропановая фракция `propane`, Насыщенный аминовый раствор `richAmine`, Асфальт деасфальтизации `sdaPitch`, Водная сажевая суспензия газоочистки `sootSlurry`, Сероводородсодержащий заводской газ `sourGas`, Отработанная серная кислота `spentAcid`, Отработанный катализатор `spentCatalyst`, Гидроочищенный дизельный компонент `sweetDiesel`, Очищенный бензин FCC `sweetFccNaphtha`, Гидроочищенный лёгкий газойль `sweetGasOil`, Гидроочищенный керосин `sweetKerosene`, Синтез-газ после очистки `syngas`, Нестабильная прямогонная нафта `unstableNaphtha`, Гудрон `vacuumResidue`, Вакуумный газойль `vgo`, Остаток висбрекинга `visResidue`, Сырой кокс с остаточной влагой `wetCoke`.

### card:1.03 · ВТ. Вакуумная перегонка мазута

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Атмосферный остаток `atmosphericResidue` | 1 | `card:1.02` |
| Подача | Технологический пар `steam` | 0,01 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,01 | `card:2.11` |
| Выпуск | Гудрон `vacuumResidue` | 0,441814596 | `card:1.08`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06` |
| Выпуск | Вакуумный газойль `vgo` | 0,558185404 | `card:1.08`, `card:2.07`, `card:2.07:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` |

При отключении варианта потеряют подачу установки `card:1.06`, `card:1.07`, `card:1.08`, `card:2.02`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.10:amine`, `card:3.05`, `card:3.07`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06`. При отключении перестанут быть достижимыми сорта Бензиновый алкилат `alkylate`, Зола и шлак `ashSlag`, Окисленный битум `bitumen`, Судовое остаточное топливо `bunkerFuel`, Пропан-пропиленовая фракция FCC `c3OlefinCut`, Бутан-бутиленовая фракция FCC `c4OlefinCut`, Нефтяной кокс `coke`, Тяжёлый газойль коксования `cokerHeavy`, Деасфальтизат `deasphaltedOil`, Гидроочищенное газойлевое сырьё FCC `fccFeed`, Тяжёлый каталитический газойль `fccHeavyOil`, Неочищенный бензин FCC `fccNaphtha`, Шламовый остаток FCC `fccSlurry`, Смесевое дизельное топливо `finishedDiesel`, Бензиновая смесь `gasoline`, Тяжёлые олигомеры `heavyOligomers`, Дизельная фракция гидрокрекинга `hydroDiesel`, Азот воздухоразделения `nitrogen`, Олигомерный бензиновый компонент `oligomerGasoline`, Насыщенный аминовый раствор `richAmine`, Асфальт деасфальтизации `sdaPitch`, Водная сажевая суспензия газоочистки `sootSlurry`, Отработанная серная кислота `spentAcid`, Отработанный катализатор `spentCatalyst`, Очищенный бензин FCC `sweetFccNaphtha`, Синтез-газ после очистки `syngas`, Гудрон `vacuumResidue`, Вакуумный газойль `vgo`, Сырой кокс с остаточной влагой `wetCoke`.

### card:1.04 · Разделение нафты на фракции

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Гидроочищенная нафта `sweetNaphtha` | 1 | `card:2.01` |
| Выпуск | Тяжёлая нафта `heavyNaphtha` | 0,58 | `card:3.01`, `card:3.02` |
| Выпуск | Лёгкая нафта `lightNaphtha` | 0,42 | `card:3.03` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:1.05 · Стабилизация бензина и газофракционирование

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | СУГ `lpg` | 1 | `card:3.01`, `card:3.02`, `card:3.03`, `card:3.07`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.07`, `card:4.09` |
| Подача | Нестабильная прямогонная нафта `unstableNaphtha` | 0,28 | `card:1.02` |
| Выпуск | Топливный газ `fuelGas` | 0,02 | `card:2.09`, `card:5.05` |
| Выпуск | Изобутан `iButane` | 0,18 | `card:3.05`, `card:3.05:raffinate` |
| Выпуск | Нормальный бутан `nButane` | 0,38 | `card:3.04` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,26 | `card:2.01` |
| Выпуск | Пентановая фракция C₅+ `naturalGasoline` | 0,02 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Пропановая фракция `propane` | 0,42 | `card:5.01` |

При отключении варианта потеряют подачу установки `card:1.06`, `card:3.04`, `card:3.05`, `card:5.01`. При отключении перестанут быть достижимыми сорта Бензиновый алкилат `alkylate`, Деасфальтизат `deasphaltedOil`, Бензиновая смесь `gasoline`, Изобутан `iButane`, Нормальный бутан `nButane`, Пропановая фракция `propane`, Асфальт деасфальтизации `sdaPitch`, Отработанная серная кислота `spentAcid`.

### card:1.06 · Смешение автомобильных бензинов

Все сорта доступны на шаге 6.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Бензиновый алкилат `alkylate` | 0,25 | `card:3.05`, `card:3.05:raffinate` |
| Подача | Изомеризат `isomerate` | 0,5 | `card:3.03` |
| Подача | Риформат `reformate` | 1 | `card:3.01`, `card:3.02` |
| Подача | Очищенный бензин FCC `sweetFccNaphtha` | 0,75 | `card:2.02` |
| Выпуск | Бензиновая смесь `gasoline` | 2,5 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Бензиновая смесь `gasoline`.

### card:1.07 · Смешение средних дистиллятов

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Пакет присадок для ДТ `dieselAdditive` | 0,000625390869 | внешняя поставка |
| Подача | Дизельная фракция гидрокрекинга `hydroDiesel` | 0,125078174 | `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06` |
| Подача | Гидроочищенный дизельный компонент `sweetDiesel` | 1 | `card:2.04`, `card:2.05`, `card:6.02` |
| Подача | Гидроочищенный керосин `sweetKerosene` | 0,125078174 | `card:2.03`, `card:2.05`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` |
| Выпуск | Смесевое дизельное топливо `finishedDiesel` | 1,25078174 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Смесевое дизельное топливо `finishedDiesel`.

### card:1.08 · Смешение мазута и остаточного судового топлива

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Атмосферный остаток `atmosphericResidue` | 1 | `card:1.02` |
| Подача | Гудрон `vacuumResidue` | 0,363636364 | `card:1.03`, `card:4.06` |
| Подача | Вакуумный газойль `vgo` | 0,454545455 | `card:1.03`, `card:4.06` |
| Выпуск | Судовое остаточное топливо `bunkerFuel` | 1,81818182 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Судовое остаточное топливо `bunkerFuel`.

### card:2.01 · Гидроочистка прямогонной нафты

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,0015 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Нафта на гидроочистку `naphtha` | 1 | `card:1.05`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.07`, `card:5.09`, `card:6.01`, `card:6.03`, `card:6.04` |
| Выпуск | Сероводород на очистку `acidGas` | 0,001 | `card:2.12` |
| Выпуск | Топливный газ `fuelGas` | 0,003 | `card:2.09`, `card:5.05` |
| Выпуск | Учитываемые потери `loss` | 0,0005 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Гидроочищенная нафта `sweetNaphtha` | 0,997 | `card:1.04` |

При отключении варианта потеряют подачу установки `card:1.04`. При отключении перестанут быть достижимыми сорта Гидроочищенная нафта `sweetNaphtha`.

### card:2.02 · Селективная гидроочистка бензина каткрекинга

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Неочищенный бензин FCC `fccNaphtha` | 1 | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` |
| Подача | Водород `hydrogen` | 0,002 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Выпуск | Сероводородсодержащий заводской газ `sourGas` | 0,0065 | `card:2.10` |
| Выпуск | Очищенный бензин FCC `sweetFccNaphtha` | 0,9955 | `card:1.06` |

При отключении варианта потеряют подачу установки `card:1.06`. При отключении перестанут быть достижимыми сорта Бензиновая смесь `gasoline`, Очищенный бензин FCC `sweetFccNaphtha`.

### card:2.03 · Гидроочистка керосина

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,002 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Прямогонный керосин `kerosene` | 1 | `card:1.02` |
| Выпуск | Сероводород на очистку `acidGas` | 0,002 | `card:2.12` |
| Выпуск | Топливный газ `fuelGas` | 0,002 | `card:2.09`, `card:5.05` |
| Выпуск | Учитываемые потери `loss` | 0,0005 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Гидроочищенный керосин `sweetKerosene` | 0,9975 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.04 · Гидроочистка дизельного топлива

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Дистилляты на гидроочистку `distillate` | 1 | `card:1.02`, `card:2.07`, `card:2.07:cokerGasOil`, `card:5.02` |
| Подача | Водород `hydrogen` | 0,005 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Выпуск | Сероводород на очистку `acidGas` | 0,0085 | `card:2.12` |
| Выпуск | Топливный газ `fuelGas` | 0,002 | `card:2.09`, `card:5.05` |
| Выпуск | Учитываемые потери `loss` | 0,0005 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,003 | `card:2.01` |
| Выпуск | Гидроочищенный дизельный компонент `sweetDiesel` | 0,991 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.05 · Гидроочистка средних дистиллятов

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Дистилляты на гидроочистку `distillate` | 1 | `card:1.02`, `card:2.07`, `card:2.07:cokerGasOil`, `card:5.02` |
| Подача | Водород `hydrogen` | 0,0052 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Прямогонный керосин `kerosene` | 0,25 | `card:1.02` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,0075 | `card:2.01` |
| Выпуск | Сероводородсодержащий заводской газ `sourGas` | 0,0132 | `card:2.10` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,002 | `card:2.11` |
| Выпуск | Гидроочищенный дизельный компонент `sweetDiesel` | 0,985 | `card:1.07` |
| Выпуск | Гидроочищенный керосин `sweetKerosene` | 0,2475 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.06 · Гидроочистка газойля

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,0075 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Лёгкий газойль `lightGasOil` | 1 | `card:2.08`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,013 | `card:2.01` |
| Выпуск | Сероводородсодержащий заводской газ `sourGas` | 0,011 | `card:2.10` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,002 | `card:2.11` |
| Выпуск | Гидроочищенный лёгкий газойль `sweetGasOil` | 0,9815 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Гидроочищенный лёгкий газойль `sweetGasOil`.

### card:2.07 · Гидроочистка сырья каталитического крекинга

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,01 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Вакуумный газойль `vgo` | 1 | `card:1.03`, `card:4.06` |
| Выпуск | Сероводород на очистку `acidGas` | 0,017 | `card:2.12` |
| Выпуск | Дистилляты на гидроочистку `distillate` | 0,012 | `card:2.04`, `card:2.05`, `card:4.10`, `card:6.02` |
| Выпуск | Гидроочищенное газойлевое сырьё FCC `fccFeed` | 0,97 | `card:4.01`, `card:4.01:cokerGasOil` |
| Выпуск | Топливный газ `fuelGas` | 0,005 | `card:2.09`, `card:5.05` |
| Выпуск | Учитываемые потери `loss` | 0,001 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,005 | `card:2.01` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.07:cokerGasOil · Гидроочистка ВГО с газойлем коксования

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Тяжёлый газойль коксования `cokerHeavy` | 0,25 | `card:4.07`, `card:4.08` |
| Подача | Водород `hydrogen` | 0,014375 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Вакуумный газойль `vgo` | 1 | `card:1.03`, `card:4.06` |
| Выпуск | Сероводород на очистку `acidGas` | 0,025625 | `card:2.12` |
| Выпуск | Дистилляты на гидроочистку `distillate` | 0,015625 | `card:2.04`, `card:2.05`, `card:4.10`, `card:6.02` |
| Выпуск | Гидроочищенное газойлевое сырьё FCC `fccFeed` | 1,206875 | `card:4.01`, `card:4.01:cokerGasOil` |
| Выпуск | Топливный газ `fuelGas` | 0,0075 | `card:2.09`, `card:5.05` |
| Выпуск | Учитываемые потери `loss` | 0,00125 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,0075 | `card:2.01` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.08 · Гидрообессеривание нефтяных остатков

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Атмосферный остаток `atmosphericResidue` | 1 | `card:1.02` |
| Подача | Водород `hydrogen` | 0,016 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Выпуск | Обессеренный нефтяной остаток `deSulfurResidue` | 0,96 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,034 | `card:2.06` |
| Выпуск | Сероводородсодержащий заводской газ `sourGas` | 0,019 | `card:2.10` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,003 | `card:2.11` |

При отключении перестанут быть достижимыми сорта Обессеренный нефтяной остаток `deSulfurResidue`.

### card:2.09 · Производство водорода паровой конверсией

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 4,3125 | внешняя поставка |
| Подача | Деминерализованная вода `deminWater` | 2,25 | внешняя поставка |
| Подача | Топливный газ `fuelGas` | 0,25 | `card:1.05`, `card:2.01`, `card:2.03`, `card:2.04`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.10`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.04`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.09`, `card:5.10`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.05`, `card:6.06` |
| Подача | Природный газ (метановая основа) `methane` | 1 | внешняя поставка |
| Выпуск | Дымовые газы `flueGas` | 7,3125 | `card:6.08` |
| Выпуск | Водород `hydrogen` | 0,5 | `card:2.01`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:3.03`, `card:3.04`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.09`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.06` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.10 · Аминовая очистка газа и регенерация раствора

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Сероводородсодержащий заводской газ `sourGas` | 1 | `card:2.02`, `card:2.05`, `card:2.06`, `card:2.08` |
| Выпуск | Сероводород на очистку `acidGas` | 0,05 | `card:2.12` |
| Выпуск | Концентрированный CO₂ `co2` | 0,01 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,94 | `card:2.09`, `card:5.05` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.10:amine · Регенерация насыщенного амина

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Насыщенный аминовый раствор `richAmine` | 1 | `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:6.02` |
| Подача | Технологический пар `steam` | 0,1 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Сероводород на очистку `acidGas` | 0,032608125 | `card:2.12` |
| Выпуск | Регенерированный аминовый раствор `leanAmine` | 0,967391875 | `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:6.02`, `card:6.08` |
| Выпуск | Возвратный конденсат пара `steamCondensate` | 0,1 | `card:5.05` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:2.11 · Отпарка кислых вод

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Кислая технологическая вода `sourWater` | 1 | `card:1.02`, `card:1.03`, `card:2.05`, `card:2.06`, `card:2.08`, `card:2.12`, `card:3.06`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:5.02`, `card:5.04`, `card:5.08`, `card:5.10`, `card:6.02` |
| Подача | Технологический пар `steam` | 0,05 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Нефтешлам `sludge` | 0,002 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислый газ отпарки вод с аммиаком `stripperAcidGas` | 0,012 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Промывная вода `water` | 1,036 | `card:1.01`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:5.04`, `card:5.07`, `card:5.10`, `card:6.06`, `card:6.07` |

При отключении перестанут быть достижимыми сорта Кислый газ отпарки вод с аммиаком `stripperAcidGas`.

### card:2.12 · Извлечение серы по Клаусу и доочистка газа

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Сероводород на очистку `acidGas` | 1 | `card:2.01`, `card:2.03`, `card:2.04`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.10`, `card:2.10:amine`, `card:4.06`, `card:5.04`, `card:5.06`, `card:5.07`, `card:5.08`, `card:5.10` |
| Подача | Технологический воздух `air` | 2,02839757 | внешняя поставка |
| Выпуск | Инертный остаток технологического воздуха `airBallast` | 1,55780933 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,529411765 | `card:2.11` |
| Выпуск | Элементарная сера `sulfur` | 0,941176471 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Инертный остаток технологического воздуха `airBallast`, Элементарная сера `sulfur`.

### card:3.01 · Риформинг с неподвижным слоем катализатора

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Тяжёлая нафта `heavyNaphtha` | 1 | `card:1.04`, `card:4.04`, `card:4.04:cokerGasOil` |
| Выпуск | Топливный газ `fuelGas` | 0,0032 | `card:2.09`, `card:5.05` |
| Выпуск | Учитываемые потери `loss` | 0,0217 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | СУГ `lpg` | 0,0657 | `card:1.05` |
| Выпуск | Риформат `reformate` | 0,851 | `card:1.06`, `card:3.08` |
| Выпуск | Водородсодержащий газ `richGas` | 0,0584 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:3.02 · Риформинг с непрерывной регенерацией

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 0,013 | внешняя поставка |
| Подача | Тяжёлая нафта `heavyNaphtha` | 1 | `card:1.04`, `card:4.04`, `card:4.04:cokerGasOil` |
| Выпуск | Дымовые газы `flueGas` | 0,0141 | `card:6.08` |
| Выпуск | Топливный газ `fuelGas` | 0,0069 | `card:2.09`, `card:5.05` |
| Выпуск | СУГ `lpg` | 0,069 | `card:1.05` |
| Выпуск | Риформат `reformate` | 0,865 | `card:1.06`, `card:3.08` |
| Выпуск | Водородсодержащий газ `richGas` | 0,058 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:3.03 · Изомеризация лёгкой нафты C₅–C₆

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,0008 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Лёгкая нафта `lightNaphtha` | 1 | `card:1.04`, `card:4.04`, `card:4.04:cokerGasOil` |
| Выпуск | Топливный газ `fuelGas` | 0,0058 | `card:2.09`, `card:5.05` |
| Выпуск | Изомеризат `isomerate` | 0,961 | `card:1.06` |
| Выпуск | СУГ `lpg` | 0,034 | `card:1.05` |

При отключении варианта потеряют подачу установки `card:1.06`. При отключении перестанут быть достижимыми сорта Бензиновая смесь `gasoline`, Изомеризат `isomerate`.

### card:3.04 · Изомеризация нормального бутана

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,0003 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Нормальный бутан `nButane` | 1 | `card:1.05`, `card:3.05`, `card:3.05:raffinate` |
| Выпуск | Топливный газ `fuelGas` | 0,0033 | `card:2.09`, `card:5.05` |
| Выпуск | Изобутан `iButane` | 0,997 | `card:3.05`, `card:3.05:raffinate` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:3.05 · Сернокислотное алкилирование

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Серная кислота для алкилирования `acidMakeup` | 0,00482758621 | внешняя поставка |
| Подача | Бутан-бутиленовая фракция FCC `c4OlefinCut` | 1,93103448 | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` |
| Подача | Изобутан `iButane` | 1 | `card:1.05`, `card:3.04` |
| Выпуск | Бензиновый алкилат `alkylate` | 1,96551724 | `card:1.06` |
| Выпуск | Нормальный бутан `nButane` | 0,965517241 | `card:3.04` |
| Выпуск | Отработанная серная кислота `spentAcid` | 0,00482758621 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта потеряют подачу установки `card:1.06`. При отключении перестанут быть достижимыми сорта Бензиновый алкилат `alkylate`, Бензиновая смесь `gasoline`, Отработанная серная кислота `spentAcid`.

### card:3.05:raffinate · Сернокислотное алкилирование рафината МТБЭ

Для пуска недоступны сорта Бутановый рафинат C₄ `c4Raffinate`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Серная кислота для алкилирования `acidMakeup` | 0,00482758621 | внешняя поставка |
| Подача | Бутановый рафинат C₄ `c4Raffinate` | 2,30651341 | `card:3.06` |
| Подача | Изобутан `iButane` | 1 | `card:1.05`, `card:3.04` |
| Выпуск | Бензиновый алкилат `alkylate` | 1,96551724 | `card:1.06` |
| Выпуск | Нормальный бутан `nButane` | 1,34099617 | `card:3.04` |
| Выпуск | Отработанная серная кислота `spentAcid` | 0,00482758621 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:3.06 · Производство бензиновых эфиров

Для пуска недоступны сорта Метанол `methanol`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Бутан-бутиленовая фракция FCC `c4OlefinCut` | 1 | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` |
| Подача | Деминерализованная вода `deminWater` | 0,0012 | внешняя поставка |
| Подача | Метанол `methanol` | 0,08 | Требуется новый источник или внешняя поставка |
| Выпуск | Бутановый рафинат C₄ `c4Raffinate` | 0,86 | `card:3.05:raffinate` |
| Выпуск | Метил-трет-бутиловый эфир (МТБЭ) `mtbe` | 0,22 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,0012 | `card:2.11` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:3.07 · Олигомеризация лёгких олефинов

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Пропан-пропиленовая фракция FCC `c3OlefinCut` | 1 | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` |
| Выпуск | Тяжёлые олигомеры `heavyOligomers` | 0,08 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | СУГ `lpg` | 0,42 | `card:1.05` |
| Выпуск | Олигомерный бензиновый компонент `oligomerGasoline` | 0,5 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Тяжёлые олигомеры `heavyOligomers`, Олигомерный бензиновый компонент `oligomerGasoline`.

### card:3.08 · Выделение бензола, толуола и ксилолов

Все сорта доступны на шаге 6.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Риформат `reformate` | 1 | `card:3.01`, `card:3.02` |
| Выпуск | Рафинат экстракции ароматики `aromaticRaffinate` | 0,3 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Бензол `benzene` | 0,08 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Тяжёлая ароматическая фракция C₉+ `heavyAromatics` | 0,1 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Пентановая фракция C₅+ `naturalGasoline` | 0,08 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Толуол `toluene` | 0,2 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Смесь ксилолов и этилбензола `xylenes` | 0,24 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Рафинат экстракции ароматики `aromaticRaffinate`, Бензол `benzene`, Тяжёлая ароматическая фракция C₉+ `heavyAromatics`, Толуол `toluene`, Смесь ксилолов и этилбензола `xylenes`.

### card:4.01 · Каталитический крекинг газойля

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 0,506 | внешняя поставка |
| Подача | Гидроочищенное газойлевое сырьё FCC `fccFeed` | 1 | `card:2.07`, `card:2.07:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` |
| Подача | Технологический пар `steam` | 0,03 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Пропан-пропиленовая фракция FCC `c3OlefinCut` | 0,067 | `card:3.07` |
| Выпуск | Бутан-бутиленовая фракция FCC `c4OlefinCut` | 0,111 | `card:3.05`, `card:3.06` |
| Выпуск | Тяжёлый каталитический газойль `fccHeavyOil` | 0,065 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Неочищенный бензин FCC `fccNaphtha` | 0,443 | `card:2.02` |
| Выпуск | Шламовый остаток FCC `fccSlurry` | 0,125 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Дымовые газы `flueGas` | 0,55 | `card:6.08` |
| Выпуск | Топливный газ `fuelGas` | 0,044 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,1 | `card:2.06` |
| Выпуск | Учитываемые потери `loss` | 0,001 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,03 | `card:2.11` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.01:cokerGasOil · Каталитический крекинг с дозированием вторичного газойля

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 0,6325 | внешняя поставка |
| Подача | Тяжёлый газойль коксования `cokerHeavy` | 0,25 | `card:4.07`, `card:4.08` |
| Подача | Гидроочищенное газойлевое сырьё FCC `fccFeed` | 1 | `card:2.07`, `card:2.07:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` |
| Подача | Технологический пар `steam` | 0,0375 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Пропан-пропиленовая фракция FCC `c3OlefinCut` | 0,08375 | `card:3.07` |
| Выпуск | Бутан-бутиленовая фракция FCC `c4OlefinCut` | 0,13875 | `card:3.05`, `card:3.06` |
| Выпуск | Тяжёлый каталитический газойль `fccHeavyOil` | 0,08125 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Неочищенный бензин FCC `fccNaphtha` | 0,55375 | `card:2.02` |
| Выпуск | Шламовый остаток FCC `fccSlurry` | 0,15625 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Дымовые газы `flueGas` | 0,6875 | `card:6.08` |
| Выпуск | Топливный газ `fuelGas` | 0,055 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,125 | `card:2.06` |
| Выпуск | Учитываемые потери `loss` | 0,00125 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,0375 | `card:2.11` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.02 · Каталитический крекинг остатков

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 1,22666667 | внешняя поставка |
| Подача | Атмосферный остаток `atmosphericResidue` | 1 | `card:1.02` |
| Подача | Вакуумный газойль `vgo` | 0,333333333 | `card:1.03`, `card:4.06` |
| Выпуск | Пропан-пропиленовая фракция FCC `c3OlefinCut` | 0,08 | `card:3.07` |
| Выпуск | Бутан-бутиленовая фракция FCC `c4OlefinCut` | 0,106666667 | `card:3.05`, `card:3.06` |
| Выпуск | Тяжёлый каталитический газойль `fccHeavyOil` | 0,133333333 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Неочищенный бензин FCC `fccNaphtha` | 0,546666667 | `card:2.02` |
| Выпуск | Шламовый остаток FCC `fccSlurry` | 0,16 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Дымовые газы `flueGas` | 1,33333333 | `card:6.08` |
| Выпуск | Топливный газ `fuelGas` | 0,0666666667 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,133333333 | `card:2.06` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.03 · Глубокий каталитический крекинг

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 0,495 | внешняя поставка |
| Подача | Технологический пар `steam` | 0,05 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Подача | Вакуумный газойль `vgo` | 1 | `card:1.03`, `card:4.06` |
| Выпуск | Пропан-пропиленовая фракция FCC `c3OlefinCut` | 0,083 | `card:3.07` |
| Выпуск | Бутан-бутиленовая фракция FCC `c4OlefinCut` | 0,126 | `card:3.05`, `card:3.06` |
| Выпуск | Тяжёлый каталитический газойль `fccHeavyOil` | 0,063 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Неочищенный бензин FCC `fccNaphtha` | 0,415 | `card:2.02` |
| Выпуск | Шламовый остаток FCC `fccSlurry` | 0,125 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Дымовые газы `flueGas` | 0,538 | `card:6.08` |
| Выпуск | Топливный газ `fuelGas` | 0,044 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,1 | `card:2.06` |
| Выпуск | Учитываемые потери `loss` | 0,001 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,05 | `card:2.11` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.04 · Гидрокрекинг дистиллятного сырья

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,0264 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Регенерированный аминовый раствор `leanAmine` | 0,04 | внешняя поставка, `card:2.10:amine` |
| Подача | Вакуумный газойль `vgo` | 1 | `card:1.03`, `card:4.06` |
| Подача | Промывная вода `water` | 0,005 | внешняя поставка, `card:2.11` |
| Выпуск | Топливный газ `fuelGas` | 0,0064 | `card:2.09`, `card:5.05` |
| Выпуск | Тяжёлая нафта `heavyNaphtha` | 0,025 | `card:3.01`, `card:3.02` |
| Выпуск | Дизельная фракция гидрокрекинга `hydroDiesel` | 0,4452 | `card:1.07` |
| Выпуск | Лёгкая нафта `lightNaphtha` | 0,1024 | `card:3.03` |
| Выпуск | СУГ `lpg` | 0,0338 | `card:1.05` |
| Выпуск | Насыщенный аминовый раствор `richAmine` | 0,0441 | `card:2.10:amine` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,005 | `card:2.11` |
| Выпуск | Гидроочищенный керосин `sweetKerosene` | 0,4095 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.04:cokerGasOil · Гидрокрекинг ВГО со вторичным газойлем

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Тяжёлый газойль коксования `cokerHeavy` | 0,25 | `card:4.07`, `card:4.08` |
| Подача | Водород `hydrogen` | 0,033 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Регенерированный аминовый раствор `leanAmine` | 0,6875 | внешняя поставка, `card:2.10:amine` |
| Подача | Вакуумный газойль `vgo` | 1 | `card:1.03`, `card:4.06` |
| Подача | Промывная вода `water` | 0,00625 | внешняя поставка, `card:2.11` |
| Выпуск | Топливный газ `fuelGas` | 0,008 | `card:2.09`, `card:5.05` |
| Выпуск | Тяжёлая нафта `heavyNaphtha` | 0,03125 | `card:3.01`, `card:3.02` |
| Выпуск | Дизельная фракция гидрокрекинга `hydroDiesel` | 0,5565 | `card:1.07` |
| Выпуск | Лёгкая нафта `lightNaphtha` | 0,128 | `card:3.03` |
| Выпуск | СУГ `lpg` | 0,04225 | `card:1.05` |
| Выпуск | Насыщенный аминовый раствор `richAmine` | 0,692625 | `card:2.10:amine` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,00625 | `card:2.11` |
| Выпуск | Гидроочищенный керосин `sweetKerosene` | 0,511875 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.05 · Мягкий гидрокрекинг ВГО

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,014 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Регенерированный аминовый раствор `leanAmine` | 0,03 | внешняя поставка, `card:2.10:amine` |
| Подача | Вакуумный газойль `vgo` | 1 | `card:1.03`, `card:4.06` |
| Подача | Промывная вода `water` | 0,015 | внешняя поставка, `card:2.11` |
| Выпуск | Гидроочищенное газойлевое сырьё FCC `fccFeed` | 0,67 | `card:4.01`, `card:4.01:cokerGasOil` |
| Выпуск | Топливный газ `fuelGas` | 0,01 | `card:2.09`, `card:5.05` |
| Выпуск | Дизельная фракция гидрокрекинга `hydroDiesel` | 0,17 | `card:1.07` |
| Выпуск | СУГ `lpg` | 0,015 | `card:1.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,06 | `card:2.01` |
| Выпуск | Насыщенный аминовый раствор `richAmine` | 0,039 | `card:2.10:amine` |
| Выпуск | Водородсодержащий газ `richGas` | 0,01 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,015 | `card:2.11` |
| Выпуск | Гидроочищенный керосин `sweetKerosene` | 0,07 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.05:cokerGasOil · Мягкий гидрокрекинг ВГО со вторичным газойлем

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Тяжёлый газойль коксования `cokerHeavy` | 0,25 | `card:4.07`, `card:4.08` |
| Подача | Водород `hydrogen` | 0,0175 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Регенерированный аминовый раствор `leanAmine` | 0,6875 | внешняя поставка, `card:2.10:amine` |
| Подача | Вакуумный газойль `vgo` | 1 | `card:1.03`, `card:4.06` |
| Подача | Промывная вода `water` | 0,01875 | внешняя поставка, `card:2.11` |
| Выпуск | Гидроочищенное газойлевое сырьё FCC `fccFeed` | 0,8375 | `card:4.01`, `card:4.01:cokerGasOil` |
| Выпуск | Топливный газ `fuelGas` | 0,0125 | `card:2.09`, `card:5.05` |
| Выпуск | Дизельная фракция гидрокрекинга `hydroDiesel` | 0,2125 | `card:1.07` |
| Выпуск | СУГ `lpg` | 0,01875 | `card:1.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,075 | `card:2.01` |
| Выпуск | Насыщенный аминовый раствор `richAmine` | 0,69875 | `card:2.10:amine` |
| Выпуск | Водородсодержащий газ `richGas` | 0,0125 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,01875 | `card:2.11` |
| Выпуск | Гидроочищенный керосин `sweetKerosene` | 0,0875 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.06 · Гидрокрекинг остатков в кипящем слое

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Свежий катализатор гидрокрекинга `catalystMakeup` | 0,0018 | внешняя поставка |
| Подача | Водород `hydrogen` | 0,025 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Подача | Промывная вода `water` | 0,02 | внешняя поставка, `card:2.11` |
| Выпуск | Сероводород на очистку `acidGas` | 0,014 | `card:2.12` |
| Выпуск | Топливный газ `fuelGas` | 0,031 | `card:2.09`, `card:5.05` |
| Выпуск | Дизельная фракция гидрокрекинга `hydroDiesel` | 0,29 | `card:1.07` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,09 | `card:2.01` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,02 | `card:2.11` |
| Выпуск | Отработанный катализатор `spentCatalyst` | 0,0018 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Гудрон `vacuumResidue` | 0,27 | `card:1.08`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06` |
| Выпуск | Вакуумный газойль `vgo` | 0,33 | `card:1.08`, `card:2.07`, `card:2.07:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` |

При отключении перестанут быть достижимыми сорта Отработанный катализатор `spentCatalyst`.

### card:4.07 · Замедленное коксование

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический пар `steam` | 0,004 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Подача | Промывная вода `water` | 0,07 | внешняя поставка, `card:2.11` |
| Выпуск | Тяжёлый газойль коксования `cokerHeavy` | 0,2905 | `card:2.07:cokerGasOil`, `card:4.01:cokerGasOil`, `card:4.04:cokerGasOil`, `card:4.05:cokerGasOil` |
| Выпуск | Топливный газ `fuelGas` | 0,107 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,1947 | `card:2.06` |
| Выпуск | СУГ `lpg` | 0,0494 | `card:1.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,0784 | `card:2.01` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,004 | `card:2.11` |
| Выпуск | Сырой кокс с остаточной влагой `wetCoke` | 0,35 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Сырой кокс с остаточной влагой `wetCoke`.

### card:4.08 · Непрерывное коксование в кипящем слое

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 0,3 | внешняя поставка |
| Подача | Технологический пар `steam` | 0,05 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Выпуск | Нефтяной кокс `coke` | 0,314 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Тяжёлый газойль коксования `cokerHeavy` | 0,23 | `card:2.07:cokerGasOil`, `card:4.01:cokerGasOil`, `card:4.04:cokerGasOil`, `card:4.05:cokerGasOil` |
| Выпуск | Дымовые газы `flueGas` | 0,326 | `card:6.08` |
| Выпуск | Топливный газ `fuelGas` | 0,1 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,2 | `card:2.06` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,13 | `card:2.01` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,05 | `card:2.11` |

При отключении перестанут быть достижимыми сорта Нефтяной кокс `coke`.

### card:4.09 · Термический крекинг нефтяных фракций

Все сорта доступны на шаге 3.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Атмосферный остаток `atmosphericResidue` | 1 | `card:1.02` |
| Выпуск | Топливный газ `fuelGas` | 0,07 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,22 | `card:2.06` |
| Выпуск | СУГ `lpg` | 0,02 | `card:1.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,17 | `card:2.01` |
| Выпуск | Остаток висбрекинга `visResidue` | 0,52 | `card:5.02` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:4.10 · Висбрекинг остатка

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Дистилляты на гидроочистку `distillate` | 0,05 | `card:1.02`, `card:2.07`, `card:2.07:cokerGasOil`, `card:5.02` |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Выпуск | Топливный газ `fuelGas` | 0,025 | `card:2.09`, `card:5.05` |
| Выпуск | Лёгкий газойль `lightGasOil` | 0,135 | `card:2.06` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,059 | `card:2.01` |
| Выпуск | Остаток висбрекинга `visResidue` | 0,831 | `card:5.02` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:5.01 · Деасфальтизация растворителем

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Пропановая фракция `propane` | 0,002 | `card:1.05`, `card:6.01`, `card:6.04` |
| Подача | Технологический пар `steam` | 0,025 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Выпуск | Деасфальтизат `deasphaltedOil` | 0,651 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Асфальт деасфальтизации `sdaPitch` | 0,351 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Возвратный конденсат пара `steamCondensate` | 0,025 | `card:5.05` |

При отключении перестанут быть достижимыми сорта Деасфальтизат `deasphaltedOil`, Асфальт деасфальтизации `sdaPitch`.

### card:5.02 · Получение окисленного битума

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 0,06 | внешняя поставка |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Подача | Остаток висбрекинга `visResidue` | 0,05 | `card:4.09`, `card:4.10` |
| Выпуск | Окисленный битум `bitumen` | 1,032 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Дистилляты на гидроочистку `distillate` | 0,016 | `card:2.04`, `card:2.05`, `card:4.10`, `card:6.02` |
| Выпуск | Дымовые газы `flueGas` | 0,053 | `card:6.08` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,009 | `card:2.11` |

При отключении перестанут быть достижимыми сорта Окисленный битум `bitumen`.

### card:5.03 · Производство базовых масел

Для пуска недоступны сорта Масляный вакуумный погон `oilDistillate`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,002 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Масляный вакуумный погон `oilDistillate` | 1 | Требуется новый источник или внешняя поставка |
| Выпуск | Ароматический экстракт масляного производства `aromaticExtract` | 0,24 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Базовое масло `baseOil` | 0,63 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,022 | `card:2.09`, `card:5.05` |
| Выпуск | Гач депарафинизации `slackWax` | 0,11 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:5.04 · Газификация нефтяных остатков

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Деминерализованная вода `deminWater` | 0,55 | внешняя поставка |
| Подача | Кислород `oxygen` | 0,82 | `card:6.07` |
| Подача | Технологический пар `steam` | 0,25 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Подача | Промывная вода `water` | 0,08 | внешняя поставка, `card:2.11` |
| Выпуск | Сероводород на очистку `acidGas` | 0,025 | `card:2.12` |
| Выпуск | Водная сажевая суспензия газоочистки `sootSlurry` | 0,095 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,12 | `card:2.11` |
| Выпуск | Технологический пар `steam` | 0,55 | `card:1.02`, `card:1.03`, `card:2.10:amine`, `card:2.11`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.03`, `card:4.07`, `card:4.08`, `card:5.01`, `card:5.04`, `card:5.09`, `card:5.10`, `card:6.08` |
| Выпуск | Синтез-газ после очистки `syngas` | 1,91 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Водная сажевая суспензия газоочистки `sootSlurry`, Синтез-газ после очистки `syngas`.

### card:5.05 · Совместная выработка пара и электроэнергии

Все сорта доступны на шаге 5.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 17,25 | внешняя поставка |
| Подача | Деминерализованная вода `deminWater` | 0,5 | внешняя поставка |
| Подача | Топливный газ `fuelGas` | 1 | `card:1.05`, `card:2.01`, `card:2.03`, `card:2.04`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.10`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.04`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.09`, `card:5.10`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.05`, `card:6.06` |
| Подача | Возвратный конденсат пара `steamCondensate` | 4,3 | `card:2.10:amine`, `card:5.01`, `card:6.08` |
| Выпуск | Дымовые газы `flueGas` | 18,25 | `card:6.08` |
| Выпуск | Пар высокого давления `hpSteam` | 1,4 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Минерализованный водный концентрат `saltConcentrate` | 0,05 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Технологический пар `steam` | 3,35 | `card:1.02`, `card:1.03`, `card:2.10:amine`, `card:2.11`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.03`, `card:4.07`, `card:4.08`, `card:5.01`, `card:5.04`, `card:5.09`, `card:5.10`, `card:6.08` |

При отключении перестанут быть достижимыми сорта Пар высокого давления `hpSteam`.

### card:5.06 · Парогазовый цикл с газификацией

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Технологический воздух `air` | 18 | внешняя поставка |
| Подача | Деминерализованная вода `deminWater` | 0,55 | внешняя поставка |
| Подача | Гудрон `vacuumResidue` | 1 | `card:1.03`, `card:4.06` |
| Выпуск | Сероводород на очистку `acidGas` | 0,025 | `card:2.12` |
| Выпуск | Зола и шлак `ashSlag` | 0,035 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Дымовые газы `flueGas` | 16,69 | `card:6.08` |
| Выпуск | Азот воздухоразделения `nitrogen` | 2,25 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Минерализованный водный концентрат `saltConcentrate` | 0,05 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Технологический пар `steam` | 0,5 | `card:1.02`, `card:1.03`, `card:2.10:amine`, `card:2.11`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.03`, `card:4.07`, `card:4.08`, `card:5.01`, `card:5.04`, `card:5.09`, `card:5.10`, `card:6.08` |

При отключении перестанут быть достижимыми сорта Зола и шлак `ashSlag`, Азот воздухоразделения `nitrogen`.

### card:5.07 · Косвенное ожижение угля

Для пуска недоступны сорта Уголь для газификации и ожижения `coal`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Уголь для газификации и ожижения `coal` | 1 | Требуется новый источник или внешняя поставка |
| Подача | Водород `hydrogen` | 0,015 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Кислород `oxygen` | 0,65 | `card:6.07` |
| Подача | Промывная вода `water` | 0,25 | внешняя поставка, `card:2.11` |
| Выпуск | Сероводород на очистку `acidGas` | 0,012 | `card:2.12` |
| Выпуск | Зола и шлак `ashSlag` | 0,12 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Концентрированный CO₂ `co2` | 1,02 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,06 | `card:2.09`, `card:5.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,14 | `card:2.01` |
| Выпуск | Водный конденсат реакционных продуктов `reactionWater` | 0,213 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Синтетический парафиновый газойль `syntheticGasOil` | 0,35 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:5.08 · Прямое ожижение угля

Для пуска недоступны сорта Уголь для газификации и ожижения `coal`, Дисперсный катализатор гидрогенизации угля `coalCatalyst`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Уголь для газификации и ожижения `coal` | 1 | Требуется новый источник или внешняя поставка |
| Подача | Дисперсный катализатор гидрогенизации угля `coalCatalyst` | 0,004 | Требуется новый источник или внешняя поставка |
| Подача | Водород `hydrogen` | 0,065 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Выпуск | Сероводород на очистку `acidGas` | 0,014 | `card:2.12` |
| Выпуск | Зола и шлак `ashSlag` | 0,204 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,05 | `card:2.09`, `card:5.05` |
| Выпуск | Водородсодержащий газ `richGas` | 0,021 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,056 | `card:2.11` |
| Выпуск | Синтетическая нефть из угля `syncrude` | 0,724 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:5.09 · Синтез углеводородов из газа

Все сорта доступны на шаге 2.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,01 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Природный газ (метановая основа) `methane` | 1 | внешняя поставка |
| Подача | Кислород `oxygen` | 1,04 | `card:6.07` |
| Подача | Технологический пар `steam` | 0,45 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Концентрированный CO₂ `co2` | 0,28 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Синтетический керосиновый компонент FT `ftKerosene` | 0,24 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,14 | `card:2.09`, `card:5.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,17 | `card:2.01` |
| Выпуск | Водный конденсат реакционных продуктов `reactionWater` | 1,32 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Синтетический парафиновый газойль `syntheticGasOil` | 0,35 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении перестанут быть достижимыми сорта Синтетический керосиновый компонент FT `ftKerosene`, Синтетический парафиновый газойль `syntheticGasOil`.

### card:5.10 · Водород из угля

Для пуска недоступны сорта Уголь для газификации и ожижения `coal`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Уголь для газификации и ожижения `coal` | 1 | Требуется новый источник или внешняя поставка |
| Подача | Кислород `oxygen` | 0,65 | `card:6.07` |
| Подача | Технологический пар `steam` | 0,9 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Подача | Промывная вода `water` | 0,35 | внешняя поставка, `card:2.11` |
| Выпуск | Сероводород на очистку `acidGas` | 0,02 | `card:2.12` |
| Выпуск | Зола и шлак `ashSlag` | 0,12 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Концентрированный CO₂ `co2` | 1,76 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,41 | `card:2.09`, `card:5.05` |
| Выпуск | Водород `hydrogen` | 0,15 | `card:2.01`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:3.03`, `card:3.04`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.09`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.06` |
| Выпуск | Кислая технологическая вода `sourWater` | 0,44 | `card:2.11` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:6.01 · Парафиновое дизельное топливо из масел и жиров

Для пуска недоступны сорта Растительные масла и животные жиры `lipidFeed`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,028 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Растительные масла и животные жиры `lipidFeed` | 1 | Требуется новый источник или внешняя поставка |
| Выпуск | Концентрированный CO₂ `co2` | 0,022 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Пыль и осадок фильтрации `filterDust` | 0,01 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,01 | `card:2.09`, `card:5.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,031 | `card:2.01` |
| Выпуск | Парафиновый дизельный компонент HVO `paraffinicDiesel` | 0,82 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Пропановая фракция `propane` | 0,035 | `card:5.01` |
| Выпуск | Водный конденсат реакционных продуктов `reactionWater` | 0,1 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:6.02 · Совместная гидрообработка нефтяного дистиллята и липидов

Для пуска недоступны сорта Растительные масла и животные жиры `lipidFeed`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Дистилляты на гидроочистку `distillate` | 1 | `card:1.02`, `card:2.07`, `card:2.07:cokerGasOil`, `card:5.02` |
| Подача | Водород `hydrogen` | 0,0152941176 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Регенерированный аминовый раствор `leanAmine` | 0,0352941176 | внешняя поставка, `card:2.10:amine` |
| Подача | Растительные масла и животные жиры `lipidFeed` | 0,176470588 | Требуется новый источник или внешняя поставка |
| Выпуск | Топливный газ `fuelGas` | 0,0129411765 | `card:2.09`, `card:5.05` |
| Выпуск | Насыщенный аминовый раствор `richAmine` | 0,0411764706 | `card:2.10:amine` |
| Выпуск | Водородсодержащий газ `richGas` | 0,0141176471 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Кислая технологическая вода `sourWater` | 0,0247058824 | `card:2.11` |
| Выпуск | Гидроочищенный дизельный компонент `sweetDiesel` | 1,13411765 | `card:1.07` |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:6.03 · Авиационный компонент из этанола по схеме ATJ

Для пуска недоступны сорта Этанол `ethanol`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Этанол `ethanol` | 1 | Требуется новый источник или внешняя поставка |
| Подача | Водород `hydrogen` | 0,009 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Выпуск | Авиационный компонент ATJ-SPK `atjJet` | 0,425 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,028 | `card:2.09`, `card:5.05` |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,075 | `card:2.01` |
| Выпуск | Водный конденсат реакционных продуктов `reactionWater` | 0,391 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Синтетический парафиновый газойль `syntheticGasOil` | 0,09 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:6.04 · Совместный выпуск дизельного и авиационного компонентов HEFA

Для пуска недоступны сорта Растительные масла и животные жиры `lipidFeed`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,034 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Растительные масла и животные жиры `lipidFeed` | 1 | Требуется новый источник или внешняя поставка |
| Выпуск | Концентрированный CO₂ `co2` | 0,028 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,016 | `card:2.09`, `card:5.05` |
| Выпуск | Авиационный компонент HEFA-SPK `hefaJet` | 0,47 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Нафта на гидроочистку `naphtha` | 0,05 | `card:2.01` |
| Выпуск | Парафиновый дизельный компонент HVO `paraffinicDiesel` | 0,33 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Пропановая фракция `propane` | 0,036 | `card:5.01` |
| Выпуск | Водный конденсат реакционных продуктов `reactionWater` | 0,104 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:6.05 · Пиролиз полиолефиновых отходов с получением масла

Для пуска недоступны сорта Подготовленные отходы ПЭ и ПП `polyolefinWaste`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Подготовленные отходы ПЭ и ПП `polyolefinWaste` | 1 | Требуется новый источник или внешняя поставка |
| Выпуск | Пыль и осадок фильтрации `filterDust` | 0,01 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,11 | `card:2.09`, `card:5.05` |
| Выпуск | Тяжёлый пиролизный воск `heavyWax` | 0,14 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Углеродистый остаток пиролиза `polymerChar` | 0,06 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Пиролизное масло полиолефинов `pyroOil` | 0,65 | `card:6.06` |
| Выпуск | Отсев сортировки пластика `sortingReject` | 0,03 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:6.06 · Облагораживание пиролизного масла из отходов пластика

Для пуска недоступны сорта Пиролизное масло полиолефинов `pyroOil`.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Водород `hydrogen` | 0,022 | внешняя поставка, `card:2.09`, `card:5.10`, `card:6.07` |
| Подача | Пиролизное масло полиолефинов `pyroOil` | 1 | `card:6.05` |
| Подача | Промывная вода `water` | 0,032 | внешняя поставка, `card:2.11` |
| Выпуск | Хлоридный сток промывки пиролизного масла `chlorideWastewater` | 0,036 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Пыль и осадок фильтрации `filterDust` | 0,008 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Топливный газ `fuelGas` | 0,024 | `card:2.09`, `card:5.05` |
| Выпуск | Тяжёлый остаток перегонки пиролизного масла `polymerPitch` | 0,13 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Водородсодержащий газ `richGas` | 0,02 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Очищенная фракция пиролизного масла `treatedPyroOil` | 0,836 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.

### card:6.07 · Водород из воды методом щелочного электролиза

Все сорта доступны на шаге 1.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Щелочной раствор электролизёра `caustic` | 0,001 | внешняя поставка |
| Подача | Промывная вода `water` | 1 | внешняя поставка, `card:2.11` |
| Выпуск | Водород `hydrogen` | 0,1 | `card:2.01`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:3.03`, `card:3.04`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.09`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.06` |
| Выпуск | Кислород `oxygen` | 0,8 | `card:5.04`, `card:5.07`, `card:5.09`, `card:5.10` |
| Выпуск | Минерализованный водный концентрат `saltConcentrate` | 0,1 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Отработанный щелочной электролит `spentElectrolyte` | 0,001 | Согласовать внешний отбор, хранение или обращение с отходом |

При отключении варианта потеряют подачу установки `card:5.04`, `card:5.09`. При отключении перестанут быть достижимыми сорта Синтетический керосиновый компонент FT `ftKerosene`, Кислород `oxygen`, Водная сажевая суспензия газоочистки `sootSlurry`, Отработанный щелочной электролит `spentElectrolyte`, Синтез-газ после очистки `syngas`, Синтетический парафиновый газойль `syntheticGasOil`.

### card:6.08 · Улавливание CO₂ из дымовых газов с передачей на хранение

Все сорта доступны на шаге 4.

| Назначение | Сорт | т/т | Варианты подключения |
|---|---|---:|---|
| Подача | Дымовые газы `flueGas` | 1 | `card:2.09`, `card:3.02`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.08`, `card:5.02`, `card:5.05`, `card:5.06` |
| Подача | Регенерированный аминовый раствор `leanAmine` | 0,0004 | внешняя поставка, `card:2.10:amine` |
| Подача | Технологический пар `steam` | 0,15 | внешняя поставка, `card:5.04`, `card:5.05`, `card:5.06` |
| Выпуск | Сжатый CO₂ на транспорт и хранение `capturedCO2` | 0,108 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Дымовые газы, обеднённые CO₂ `offGas` | 0,882 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Водный конденсат реакционных продуктов `reactionWater` | 0,01 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Деградированный аминовый раствор `spentAmine` | 0,0004 | Согласовать внешний отбор, хранение или обращение с отходом |
| Выпуск | Возвратный конденсат пара `steamCondensate` | 0,15 | `card:5.05` |

При отключении перестанут быть достижимыми сорта Сжатый CO₂ на транспорт и хранение `capturedCO2`, Дымовые газы, обеднённые CO₂ `offGas`, Деградированный аминовый раствор `spentAmine`.

## Индекс материальных связей

Для каждого сорта любая установка слева совместима по идентификатору среды с каждым получателем справа.

| Сорт | Все источники внутри | Все потребители внутри |
|---|---|---|
| Сероводород на очистку `acidGas` | `card:2.01`, `card:2.03`, `card:2.04`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.10`, `card:2.10:amine`, `card:4.06`, `card:5.04`, `card:5.06`, `card:5.07`, `card:5.08`, `card:5.10` | `card:2.12` |
| Серная кислота для алкилирования `acidMakeup` | — | `card:3.05`, `card:3.05:raffinate` |
| Технологический воздух `air` | — | `card:2.09`, `card:2.12`, `card:3.02`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.08`, `card:5.02`, `card:5.05`, `card:5.06` |
| Инертный остаток технологического воздуха `airBallast` | `card:2.12` | — |
| Бензиновый алкилат `alkylate` | `card:3.05`, `card:3.05:raffinate` | `card:1.06` |
| Ароматический экстракт масляного производства `aromaticExtract` | `card:5.03` | — |
| Рафинат экстракции ароматики `aromaticRaffinate` | `card:3.08` | — |
| Зола и шлак `ashSlag` | `card:5.06`, `card:5.07`, `card:5.08`, `card:5.10` | — |
| Авиационный компонент ATJ-SPK `atjJet` | `card:6.03` | — |
| Атмосферный остаток `atmosphericResidue` | `card:1.02` | `card:1.03`, `card:1.08`, `card:2.08`, `card:4.02`, `card:4.09` |
| Базовое масло `baseOil` | `card:5.03` | — |
| Бензол `benzene` | `card:3.08` | — |
| Окисленный битум `bitumen` | `card:5.02` | — |
| Дренаж ЭЛОУ `brine` | `card:1.01` | — |
| Судовое остаточное топливо `bunkerFuel` | `card:1.08` | — |
| Пропан-пропиленовая фракция FCC `c3OlefinCut` | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` | `card:3.07` |
| Бутан-бутиленовая фракция FCC `c4OlefinCut` | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` | `card:3.05`, `card:3.06` |
| Бутановый рафинат C₄ `c4Raffinate` | `card:3.06` | `card:3.05:raffinate` |
| Сжатый CO₂ на транспорт и хранение `capturedCO2` | `card:6.08` | — |
| Свежий катализатор гидрокрекинга `catalystMakeup` | — | `card:4.06` |
| Щелочной раствор электролизёра `caustic` | — | `card:6.07` |
| Хлоридный сток промывки пиролизного масла `chlorideWastewater` | `card:6.06` | — |
| Концентрированный CO₂ `co2` | `card:2.10`, `card:5.07`, `card:5.09`, `card:5.10`, `card:6.01`, `card:6.04` | — |
| Уголь для газификации и ожижения `coal` | — | `card:5.07`, `card:5.08`, `card:5.10` |
| Дисперсный катализатор гидрогенизации угля `coalCatalyst` | — | `card:5.08` |
| Нефтяной кокс `coke` | `card:4.08` | — |
| Тяжёлый газойль коксования `cokerHeavy` | `card:4.07`, `card:4.08` | `card:2.07:cokerGasOil`, `card:4.01:cokerGasOil`, `card:4.04:cokerGasOil`, `card:4.05:cokerGasOil` |
| Нефть сырая `crude` | — | `card:1.01` |
| Обессеренный нефтяной остаток `deSulfurResidue` | `card:2.08` | — |
| Деасфальтизат `deasphaltedOil` | `card:5.01` | — |
| Деминерализованная вода `deminWater` | — | `card:2.09`, `card:3.06`, `card:5.04`, `card:5.05`, `card:5.06` |
| Деэмульгатор ЭЛОУ `demulsifier` | — | `card:1.01` |
| Обессоленная нефть `desalted` | `card:1.01` | `card:1.02` |
| Депарафинизированное ДТ `diesel` | — | — |
| Пакет присадок для ДТ `dieselAdditive` | — | `card:1.07` |
| Дистилляты на гидроочистку `distillate` | `card:1.02`, `card:2.07`, `card:2.07:cokerGasOil`, `card:5.02` | `card:2.04`, `card:2.05`, `card:4.10`, `card:6.02` |
| Этанол `ethanol` | — | `card:6.03` |
| Гидроочищенное газойлевое сырьё FCC `fccFeed` | `card:2.07`, `card:2.07:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` | `card:4.01`, `card:4.01:cokerGasOil` |
| Тяжёлый каталитический газойль `fccHeavyOil` | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` | — |
| Неочищенный бензин FCC `fccNaphtha` | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` | `card:2.02` |
| Шламовый остаток FCC `fccSlurry` | `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03` | — |
| Пыль и осадок фильтрации `filterDust` | `card:6.01`, `card:6.05`, `card:6.06` | — |
| Смесевое дизельное топливо `finishedDiesel` | `card:1.07` | — |
| Дымовые газы `flueGas` | `card:2.09`, `card:3.02`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.08`, `card:5.02`, `card:5.05`, `card:5.06` | `card:6.08` |
| Синтетический керосиновый компонент FT `ftKerosene` | `card:5.09` | — |
| Топливный газ `fuelGas` | `card:1.05`, `card:2.01`, `card:2.03`, `card:2.04`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.10`, `card:3.01`, `card:3.02`, `card:3.03`, `card:3.04`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.09`, `card:5.10`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.05`, `card:6.06` | `card:2.09`, `card:5.05` |
| Бензиновая смесь `gasoline` | `card:1.06` | — |
| Тяжёлая ароматическая фракция C₉+ `heavyAromatics` | `card:3.08` | — |
| Тяжёлая нафта `heavyNaphtha` | `card:1.04`, `card:4.04`, `card:4.04:cokerGasOil` | `card:3.01`, `card:3.02` |
| Тяжёлые олигомеры `heavyOligomers` | `card:3.07` | — |
| Тяжёлый пиролизный воск `heavyWax` | `card:6.05` | — |
| Авиационный компонент HEFA-SPK `hefaJet` | `card:6.04` | — |
| Пар высокого давления `hpSteam` | `card:5.05` | — |
| Дизельная фракция гидрокрекинга `hydroDiesel` | `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06` | `card:1.07` |
| Водород `hydrogen` | `card:2.09`, `card:5.10`, `card:6.07` | `card:2.01`, `card:2.02`, `card:2.03`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:2.08`, `card:3.03`, `card:3.04`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:5.03`, `card:5.07`, `card:5.08`, `card:5.09`, `card:6.01`, `card:6.02`, `card:6.03`, `card:6.04`, `card:6.06` |
| Изобутан `iButane` | `card:1.05`, `card:3.04` | `card:3.05`, `card:3.05:raffinate` |
| Изомеризат `isomerate` | `card:3.03` | `card:1.06` |
| Прямогонный керосин `kerosene` | `card:1.02` | `card:2.03`, `card:2.05` |
| Регенерированный аминовый раствор `leanAmine` | `card:2.10:amine` | `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:6.02`, `card:6.08` |
| Лёгкий газойль `lightGasOil` | `card:2.08`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10` | `card:2.06` |
| Лёгкая нафта `lightNaphtha` | `card:1.04`, `card:4.04`, `card:4.04:cokerGasOil` | `card:3.03` |
| Растительные масла и животные жиры `lipidFeed` | — | `card:6.01`, `card:6.02`, `card:6.04` |
| Учитываемые потери `loss` | `card:2.01`, `card:2.03`, `card:2.04`, `card:2.07`, `card:2.07:cokerGasOil`, `card:3.01`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.03` | — |
| СУГ `lpg` | `card:3.01`, `card:3.02`, `card:3.03`, `card:3.07`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.07`, `card:4.09` | `card:1.05` |
| Природный газ (метановая основа) `methane` | — | `card:2.09`, `card:5.09` |
| Метанол `methanol` | — | `card:3.06` |
| Метил-трет-бутиловый эфир (МТБЭ) `mtbe` | `card:3.06` | — |
| Нормальный бутан `nButane` | `card:1.05`, `card:3.05`, `card:3.05:raffinate` | `card:3.04` |
| Нафта на гидроочистку `naphtha` | `card:1.05`, `card:2.04`, `card:2.05`, `card:2.06`, `card:2.07`, `card:2.07:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.09`, `card:4.10`, `card:5.07`, `card:5.09`, `card:6.01`, `card:6.03`, `card:6.04` | `card:2.01` |
| Пентановая фракция C₅+ `naturalGasoline` | `card:1.05`, `card:3.08` | — |
| Азот воздухоразделения `nitrogen` | `card:5.06` | — |
| Дымовые газы, обеднённые CO₂ `offGas` | `card:6.08` | — |
| Масляный вакуумный погон `oilDistillate` | — | `card:5.03` |
| Олигомерный бензиновый компонент `oligomerGasoline` | `card:3.07` | — |
| Кислород `oxygen` | `card:6.07` | `card:5.04`, `card:5.07`, `card:5.09`, `card:5.10` |
| Парафиновый дизельный компонент HVO `paraffinicDiesel` | `card:6.01`, `card:6.04` | — |
| Углеродистый остаток пиролиза `polymerChar` | `card:6.05` | — |
| Тяжёлый остаток перегонки пиролизного масла `polymerPitch` | `card:6.06` | — |
| Подготовленные отходы ПЭ и ПП `polyolefinWaste` | — | `card:6.05` |
| Пропановая фракция `propane` | `card:1.05`, `card:6.01`, `card:6.04` | `card:5.01` |
| Пиролизное масло полиолефинов `pyroOil` | `card:6.05` | `card:6.06` |
| Водный конденсат реакционных продуктов `reactionWater` | `card:5.07`, `card:5.09`, `card:6.01`, `card:6.03`, `card:6.04`, `card:6.08` | — |
| Риформат `reformate` | `card:3.01`, `card:3.02` | `card:1.06`, `card:3.08` |
| Насыщенный аминовый раствор `richAmine` | `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:6.02` | `card:2.10:amine` |
| Водородсодержащий газ `richGas` | `card:3.01`, `card:3.02`, `card:4.05`, `card:4.05:cokerGasOil`, `card:5.08`, `card:6.02`, `card:6.06` | — |
| Минерализованный водный концентрат `saltConcentrate` | `card:5.05`, `card:5.06`, `card:6.07` | — |
| Асфальт деасфальтизации `sdaPitch` | `card:5.01` | — |
| Гач депарафинизации `slackWax` | `card:5.03` | — |
| Нефтешлам `sludge` | `card:1.01`, `card:2.11` | — |
| Водная сажевая суспензия газоочистки `sootSlurry` | `card:5.04` | — |
| Отсев сортировки пластика `sortingReject` | `card:6.05` | — |
| Сероводородсодержащий заводской газ `sourGas` | `card:2.02`, `card:2.05`, `card:2.06`, `card:2.08` | `card:2.10` |
| Кислая технологическая вода `sourWater` | `card:1.02`, `card:1.03`, `card:2.05`, `card:2.06`, `card:2.08`, `card:2.12`, `card:3.06`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:4.08`, `card:5.02`, `card:5.04`, `card:5.08`, `card:5.10`, `card:6.02` | `card:2.11` |
| Отработанная серная кислота `spentAcid` | `card:3.05`, `card:3.05:raffinate` | — |
| Деградированный аминовый раствор `spentAmine` | `card:6.08` | — |
| Отработанный катализатор `spentCatalyst` | `card:4.06` | — |
| Отработанный щелочной электролит `spentElectrolyte` | `card:6.07` | — |
| Технологический пар `steam` | `card:5.04`, `card:5.05`, `card:5.06` | `card:1.02`, `card:1.03`, `card:2.10:amine`, `card:2.11`, `card:4.01`, `card:4.01:cokerGasOil`, `card:4.03`, `card:4.07`, `card:4.08`, `card:5.01`, `card:5.04`, `card:5.09`, `card:5.10`, `card:6.08` |
| Возвратный конденсат пара `steamCondensate` | `card:2.10:amine`, `card:5.01`, `card:6.08` | `card:5.05` |
| Кислый газ отпарки вод с аммиаком `stripperAcidGas` | `card:2.11` | — |
| Элементарная сера `sulfur` | `card:2.12` | — |
| Гидроочищенный дизельный компонент `sweetDiesel` | `card:2.04`, `card:2.05`, `card:6.02` | `card:1.07` |
| Очищенный бензин FCC `sweetFccNaphtha` | `card:2.02` | `card:1.06` |
| Гидроочищенный лёгкий газойль `sweetGasOil` | `card:2.06` | — |
| Гидроочищенный керосин `sweetKerosene` | `card:2.03`, `card:2.05`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` | `card:1.07` |
| Гидроочищенная нафта `sweetNaphtha` | `card:2.01` | `card:1.04` |
| Синтетическая нефть из угля `syncrude` | `card:5.08` | — |
| Синтез-газ после очистки `syngas` | `card:5.04` | — |
| Синтетический парафиновый газойль `syntheticGasOil` | `card:5.07`, `card:5.09`, `card:6.03` | — |
| Толуол `toluene` | `card:3.08` | — |
| Очищенная фракция пиролизного масла `treatedPyroOil` | `card:6.06` | — |
| Нестабильная прямогонная нафта `unstableNaphtha` | `card:1.02` | `card:1.05` |
| Гудрон `vacuumResidue` | `card:1.03`, `card:4.06` | `card:1.08`, `card:4.06`, `card:4.07`, `card:4.08`, `card:4.10`, `card:5.01`, `card:5.02`, `card:5.04`, `card:5.06` |
| Вакуумный газойль `vgo` | `card:1.03`, `card:4.06` | `card:1.08`, `card:2.07`, `card:2.07:cokerGasOil`, `card:4.02`, `card:4.03`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil` |
| Остаток висбрекинга `visResidue` | `card:4.09`, `card:4.10` | `card:5.02` |
| Промывная вода `water` | `card:2.11` | `card:1.01`, `card:4.04`, `card:4.04:cokerGasOil`, `card:4.05`, `card:4.05:cokerGasOil`, `card:4.06`, `card:4.07`, `card:5.04`, `card:5.07`, `card:5.10`, `card:6.06`, `card:6.07` |
| Сырой кокс с остаточной влагой `wetCoke` | `card:4.07` | — |
| Смесь ксилолов и этилбензола `xylenes` | `card:3.08` | — |

См. [методику аудита](../audit.md), [символический расчёт для всех составов завода](configurations.md) и [численные примеры](experiments.md).
