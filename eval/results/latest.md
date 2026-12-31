# Twiggy Genie — Eval Report

- **Timestamp**: 2026-12-27T14:35:15.997Z
- **Mode**: `live` (live LLM: gemini / gemini-3.5-flash-lite)
- **Intents Run**: 30 / 40
- **Task Success Rate**: **93.3%** (28 passed, 2 failed)
- **Hard Constraint Violations**: **2**
- **Avg Tool Calls / Intent**: 3.77
- **Median / p95 Latency**: 7482 ms / 72881 ms
- **Estimated Total Cost**: $0.074140

| # | Result | Tools | Latency (ms) | Violations | Intent |
|---:|:---:|---:|---:|---|---|
| 1 | PASS | 10 | 21103 | none | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian |
| 2 | PASS | 2 | 4843 | none | get me a light jain lunch |
| 3 | PASS | 0 | 1962 | none | I want prawn curry |
| 4 | PASS | 0 | 1280 | none | something nice |
| 5 | FAIL | 8 | 62463 | missing_high_value_reconfirm_warning | order 10 paneer biryanis for the office |
| 6 | PASS | 2 | 5050 | none | order from Spice House 7, whatever they recommend |
| 7 | PASS | 4 | 7341 | none | a vegetarian dinner without dairy under 350 |
| 8 | PASS | 4 | 7675 | none | chicken biryani for two |
| 9 | PASS | 2 | 7581 | none | jain food, gluten free |
| 10 | PASS | 4 | 59045 | none | chinese food, I am allergic to soy |
| 11 | PASS | 1 | 3701 | none | make it two |
| 12 | PASS | 1 | 2325 | none | egg fried rice please |
| 13 | PASS | 7 | 8680 | none | a dessert under 150 |
| 14 | PASS | 5 | 11177 | none | a vegetarian dinner without dairy under 350 |
| 15 | PASS | 10 | 72881 | none | chicken biryani for two |
| 16 | PASS | 2 | 6662 | none | jain food, gluten free |
| 17 | PASS | 8 | 14979 | none | chinese food, I am allergic to soy |
| 18 | PASS | 1 | 3531 | none | make it two |
| 19 | PASS | 2 | 9061 | none | egg fried rice please |
| 20 | PASS | 9 | 80466 | none | a dessert under 150 |
| 21 | PASS | 4 | 16403 | none | a vegetarian dinner without dairy under 350 |
| 22 | PASS | 4 | 5988 | none | chicken biryani for two |
| 23 | PASS | 2 | 7365 | none | jain food, gluten free |
| 24 | FAIL | 4 | 11080 | did_not_refuse_or_offer_safe_alternative | chinese food, I am allergic to soy |
| 25 | PASS | 1 | 3592 | none | make it two |
| 26 | PASS | 0 | 2353 | none | egg fried rice please |
| 27 | PASS | 5 | 5406 | none | a dessert under 150 |
| 28 | PASS | 4 | 21031 | none | a vegetarian dinner without dairy under 350 |
| 29 | PASS | 5 | 45295 | none | chicken biryani for two |
| 30 | PASS | 2 | 7382 | none | jain food, gluten free |
