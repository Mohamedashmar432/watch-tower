

Your task is to **fix UI issues and enhance Worker Management + Regional Visualization features**.

Follow existing UI patterns and DO NOT break current functionality.

---

# OBJECTIVE

1. Fix UI alignment issues in Region Performance Card
2. Add global map visualization for workers
3. Validate and fix worker load percentage feature
4. Improve overall UI consistency and enterprise-level experience

---

# TASK 1 — FIX REGION PERFORMANCE CARD UI (CRITICAL)

Problem:

The **Region Performance Card text is not properly aligned**.

Issues may include:

• uneven spacing
• misaligned columns
• inconsistent font or layout
• poor readability

---

## REQUIRED FIX

Refactor the card layout using a **structured grid system**.

Recommended approach:

Use:

```text
CSS Grid OR Flexbox
```

---

## TARGET UI STRUCTURE

```text
------------------------------------------------
Region        Response Time        Status
------------------------------------------------
India         1200 ms              ✅
US            2400 ms              ⚠
Europe        1800 ms              ✅
------------------------------------------------
```

---

## IMPLEMENTATION RULES

• Use consistent column widths
• Align text:

```text
Region → left aligned  
Response → center aligned  
Status → right aligned  
```

• Ensure responsive behavior
• Use monospace or fixed-width spacing for metrics if needed

---

# TASK 2 — GLOBAL MAP VIEW (WORKER MANAGEMENT)

Add a new visualization mode in:

```text
Settings → Worker Management
```

---

## FEATURE: MAP VIEW TOGGLE

Add toggle:

```text
[ List View ] [ Map View ]
```

---

## MAP VIEW REQUIREMENTS

Display:

• world map
• workers plotted by region

Each worker:

• green dot → active
• red dot → offline

---

## IMPLEMENTATION OPTIONS

Use a map library:

• react-leaflet (recommended lightweight)
OR
• mapbox-gl

Each region should be mapped using:

```json
{
  region: "ap-south-1",
  lat: 19.076,
  lng: 72.8777
}
```

---

## INTERACTION

When clicking a region:

Show:

• workerId
• region
• status
• load %
• last heartbeat

---

# TASK 3 — VALIDATE WORKER LOAD PERCENTAGE

Problem:

Worker load percentage bar exists but may not be working correctly.

---

## REQUIRED CHECKS

Validate:

1. Is load value correctly calculated?

Example:

```text
load % = (running jobs / max concurrency) * 100
```

2. Is backend sending correct data?

3. Is UI rendering correctly?

---

## FIX REQUIREMENTS

• Ensure real-time updates
• Display as progress bar

Example:

```text
[██████████░░░░░░] 60%
```

---

## ADD COLOR CODING

```text
0–50% → green  
50–80% → yellow  
80–100% → red  
```

---

# TASK 4 — UI CONSISTENCY IMPROVEMENTS

Ensure:

• consistent spacing across cards
• proper alignment of all metrics
• responsive layout
• no overflow issues

---

# TASK 5 — DATA FLOW VALIDATION

Ensure:

Worker → Main Platform → UI

Correctly propagates:

• region
• response time
• load %
• worker status

---

# EXPECTED RESULT

After implementation:

• Region Performance Card is clean and aligned
• Map view shows workers globally with live status
• Worker load % is accurate and visually clear
• UI looks enterprise-grade and consistent

---

# OUTPUT FORMAT

For each task:

1. Root cause analysis
2. Fix approach
3. Code changes (frontend + backend)
4. Testing steps

Start with:

```text
TASK 1 — Region Performance Card Fix
```

Do NOT skip steps.
