:::header
institution: Nuwell University
name: Exemplo Mermaid
title: Diagramas de Astronomia
:::

# Diagramas de Processos Astronômicos com Mermaid

Mermaid é uma ferramenta incrível para renderizar gráficos e diagramas diretamente de blocos de código em markdown.

Vamos explorar alguns tipos comuns de diagramas aplicados ao céu.

---

## 1. Fluxograma (Flowchart)

Fluxograma básico mostrando o ciclo de vida de uma estrela a partir de sua massa inicial.

```mermaid
graph TD
    A[Nuvem molecular] --> B{Estrela massiva?}
    B -- Sim --> C[Supergigante]
    B -- Não --> D[Gigante vermelha]
    C --> E[Supernova]
    D --> F[Nebulosa planetária]
    E --> G[Estrela de nêutrons ou buraco negro]
    F --> H[Anã branca]
```

---

## 2. Diagrama de Sequência (Sequence Diagram)

Útil para demonstrar a interação entre o pesquisador, o agendador e o telescópio.

```mermaid
sequenceDiagram
    autonumber
    Pesquisador->>Agendador: Solicita observação do cometa
    Agendador->>Catálogo: Consulta coordenadas do alvo
    Catálogo-->>Agendador: Ascensão reta e declinação
    Agendador->>Telescópio: Reserva a janela de céu limpo
    Telescópio-->>Pesquisador: Confirma a sessão
    Pesquisador->>Telescópio: Inicia a captura
```

---

## 3. Diagrama de Classe (Class Diagram)

Representação orientada a objetos da hierarquia do Sistema Solar.

```mermaid
classDiagram
    class CorpoCeleste {
        +string nome
        +float raioKm
        +orbitar()
    }
    class Estrela {
        +float massaSolar
        +emitirLuz()
    }
    class Planeta {
        +float aUa
        +float excentricidade
        +periodoKepler()
    }
    class Satelite {
        +float periodoDias
        +orbitarPlaneta()
    }
    CorpoCeleste <|-- Estrela
    CorpoCeleste <|-- Planeta
    CorpoCeleste <|-- Satelite
    Planeta --> Satelite : possui
```

---

## 4. Gráfico de Gantt (Gantt Chart)

Demonstração de cronograma de uma missão fictícia ao cometa Boreal.

```mermaid
gantt
    title Cronograma da missão ao cometa Boreal
    dateFormat  YYYY-MM-DD
    section Planejamento
    Definição dos alvos :active, 2027-01-05, 2027-01-18
    section Cruzeiro
    Viagem até a órbita do cometa : 2027-01-19, 45d
    Calibração dos instrumentos : 2027-02-20, 10d
    section Encontro
    Coleta de imagens : 2027-03-03, 12d
    Análise dos dados : 2027-03-15, 8d
```
