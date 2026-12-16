/* A hand-written sample plan so the prototype works with no AI connection. */
window.ZEN_SAMPLE = {
  title: "Photosynthesis, gently",
  source: "sample",
  concepts: [
    {
      name: "What photosynthesis is",
      summary: "Plants turn light into stored energy. That is the whole idea: light in, food out.",
      questions: [
        { level: 1, prompt: "Photosynthesis is how plants make food using…", options: ["Light", "Sound"], answer: "Light",
          explain: "Plants capture light energy and store it as sugar. Light is the energy source." },
        { level: 2, prompt: "Which best describes photosynthesis?", options: ["Turning light energy into stored chemical energy", "Breaking down food to release heat", "Absorbing minerals through the roots", "Moving water up the stem"], answer: "Turning light energy into stored chemical energy",
          explain: "The key move is light energy becoming chemical energy, stored in sugar." },
        { level: 3, prompt: "A plant is kept in complete darkness for two weeks. What is the most direct reason it struggles?", options: ["It cannot run photosynthesis without light", "It has too much water", "Its roots grow too fast", "It makes too much oxygen"], answer: "It cannot run photosynthesis without light",
          explain: "Without light there is no energy input, so the plant cannot make its sugar." }
      ]
    },
    {
      name: "The ingredients",
      summary: "Photosynthesis needs three things: light, water and carbon dioxide.",
      questions: [
        { level: 1, prompt: "Which of these does a plant take in from the air?", options: ["Carbon dioxide", "Sugar"], answer: "Carbon dioxide",
          explain: "Tiny openings called stomata let carbon dioxide in." },
        { level: 2, prompt: "Which set lists the three inputs of photosynthesis?", options: ["Light, water, carbon dioxide", "Light, oxygen, glucose", "Water, glucose, nitrogen", "Soil, oxygen, heat"], answer: "Light, water, carbon dioxide",
          explain: "Light, water and carbon dioxide go in. Glucose and oxygen come out." },
        { level: 3, prompt: "A sealed jar holds a healthy plant in bright light, but all the carbon dioxide is removed. What happens to photosynthesis?", options: ["It slows or stops because a key ingredient is missing", "It speeds up because there is less clutter", "It switches to making carbon dioxide", "Nothing changes"], answer: "It slows or stops because a key ingredient is missing",
          explain: "Carbon dioxide is one of the three inputs, so removing it limits the whole process." }
      ]
    },
    {
      name: "Where it happens",
      summary: "Inside leaf cells, tiny structures called chloroplasts hold chlorophyll, the green pigment that catches light.",
      questions: [
        { level: 1, prompt: "Chlorophyll is the pigment that makes plants look…", options: ["Green", "Purple"], answer: "Green",
          explain: "Chlorophyll reflects green light and absorbs mostly red and blue." },
        { level: 2, prompt: "Where does photosynthesis take place inside a plant cell?", options: ["Chloroplasts", "Nucleus", "Cell wall", "Vacuole"], answer: "Chloroplasts",
          explain: "Chloroplasts contain the chlorophyll and the machinery for photosynthesis." },
        { level: 3, prompt: "Some leaves are green in the middle and white at the edges. Which part would make the least sugar?", options: ["The white edges, with little chlorophyll", "The green middle, with lots of chlorophyll", "Both make the same amount", "Neither makes any"], answer: "The white edges, with little chlorophyll",
          explain: "Less chlorophyll means less light is captured, so less sugar is made there." }
      ]
    },
    {
      name: "What comes out, and why it matters",
      summary: "The plant makes glucose for itself and releases oxygen that many living things breathe.",
      questions: [
        { level: 1, prompt: "Which gas do plants release during photosynthesis?", options: ["Oxygen", "Carbon dioxide"], answer: "Oxygen",
          explain: "Oxygen is a by-product that leaves through the stomata." },
        { level: 2, prompt: "What are the two products of photosynthesis?", options: ["Glucose and oxygen", "Water and carbon dioxide", "Glucose and carbon dioxide", "Oxygen and nitrogen"], answer: "Glucose and oxygen",
          explain: "Glucose is stored energy for the plant. Oxygen is released into the air." },
        { level: 3, prompt: "Why do animals depend on photosynthesis, even if they never eat a plant?", options: ["It supplies oxygen and sits at the base of food chains", "It makes the soil warmer", "It produces carbon dioxide for them to breathe", "It removes all water from the air"], answer: "It supplies oxygen and sits at the base of food chains",
          explain: "Plants release oxygen and are the starting energy source for nearly every food chain." }
      ]
    }
  ]
};
