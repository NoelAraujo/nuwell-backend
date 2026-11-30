# Figuras com legenda

Este exemplo mostra figuras com legenda e fonte usando o bloco `:::figure`.

Exemplo de citação no meio do texto:
Como mostrado na @fig:terra, a imagem local permite observar continentes, oceanos e nuvens sem depender de um link externo.

:::figure {#fig:terra}
![Terra vista do espaço](terra.webp)
A Terra aparece iluminada de forma quase completa, com continentes e oceanos em contraste.
Fonte: [NASA](https://images.nasa.gov/details/PIA18033)
:::

---

Outra citação no meio do texto: na @fig:lua, usamos o asset local `lua.jpg` para validar o fluxo de imagens da pasta da aula.
Para manter consistência em material escrito, você pode citar o identificador da figura como `fig:lua`.

---

:::figure {#fig:lua}
![Lua em fase cheia](lua.jpg)
A Lua em fase cheia mostra crateras e regiões escuras com boa definição.
Fonte: [NASA](https://images.nasa.gov/details/KSC-20240819-PH-JBS01_0022)
:::

---

Como comparação, imagens markdown sem `:::figure` continuam funcionando e não entram na numeração:

![Terra sem bloco figure](terra.webp)
