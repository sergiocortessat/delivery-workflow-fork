## Tasks

<!--
  Cada task lleva el agente que la ejecuta. Una ronda implementa una sola task de código.
  Agrupa las tasks de código en rondas cohesivas por capa arquitectónica o módulo
  (de 1 a 3 rondas de código por issue; una cuarta solo si el cambio no se puede probar junto,
  con su motivo en el plan): no separes en micro-rondas un único fichero o subcomando de la
  misma capa. El manejo de errores y los casos de borde van con la lógica a la que pertenecen.
  Cada task de código indica «- **Ronda:** N» (coincidente con «### Ronda N» del plan).
  El linter y el formateador van dentro de cada task de código.
  code-tester entra solo en la ronda de la última task de código y prueba todas las rondas juntas.
  El orquestador marca la task de code-developer cuando checks.mjs run da pass o none,
  las de code-tester cuando pasa, y las de concept-developer y concept-tester cuando pasa el cierre del bloque.
  TASK-01 se ejecuta antes de la ronda 1, con el código sin tocar: el agente solo lee su bloque (`read N --task TASK-01`)
  y ejecuta la suite, sin spec ni plan completos. Su resultado es la partida del code-tester que cierra el bloque.
-->

### Fase 1: Preparación

- [ ] **TASK-01:** Ejecutar la suite de tests actual para conocer el estado de partida
  - **Agente:** `code-tester`
  - **Ronda:** 0

### Fase 2: Implementación

- [ ] **TASK-02:** Modificar o crear la lógica técnica definida en el plan, con su manejo de errores y los casos de borde de la spec
  - **Agente:** `code-developer`
  - **Ronda:** 1
- [ ] **TASK-03:** Al cerrar el bloque, actualizar la documentación desfasada. Si no la hay, se marca hecha sin editar.
  - **Agente:** `concept-developer`

### Fase 3: Verificación

- [ ] **TASK-04:** Escribir y ejecutar los tests definidos en el plan
  - **Agente:** `code-tester`
- [ ] **TASK-05:** Comprobar que la documentación y la spec dicen lo mismo que el código
  - **Agente:** `concept-tester`

### Fase 4: Pull request

- [ ] **TASK-06:** Generar el mensaje de commit y guardar el trozo
  - **Agente:** `orquestador`
- [ ] **TASK-07:** Pedir la revisión si la issue nombra revisores
  - **Agente:** `orquestador`
