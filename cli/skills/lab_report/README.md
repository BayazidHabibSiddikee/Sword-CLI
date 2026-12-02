# Lab Report Writing Skill - RUET 32 Semester

## Overview
This skill provides consistent lab report generation for RUET 32 Semester courses with **always-fixed cover pages** and standardized formatting.

## Features
- **Fixed cover page** that never changes between reports
- **Standardized formatting**: font, size, margins, spacing
- **Structured sections**: Abstract, Introduction, Theory, Experimental, Results, Discussion, Conclusion, References
- **Citation style**: IEEE format
- **Academic integrity** guidelines

## Usage

### Via SwordCLI:
```
sword --persona lab_report_writer --lab-report 1 "Your Name" "2024-01-15" "Lab 1: Diodes"
```

### Via Command Line:
The skill integrates with SwordCLI's persona system. Use `--persona lab_report_writer` to activate the lab report writing mode.

### Template System:
- **Cover page**: Always fixed, never changes
- **Body content**: Generated per lab number and title
- **Formatting**: Always consistent (font, size, margins, spacing)

## File Structure
```
cli/skills/lab_report/
├── skill.manifest.json    # Registry manifest
├── lab_report_guide.md    # Formatting guide (this file)
└── lab_report_template.md # Template markup format
```

### Generated Report Format:
```
[COVER PAGE PRESERVED - DO NOT MODIFY]

[Fixed cover page content - identical for all reports]

[Body report starts here with consistent formatting]

Abstract: ...

Introduction: ...

Theory: ...

Experimental Setup: ...

Results: ...

Discussion: ...

Conclusion: ...

References: ...

Appendices (if applicable): ...
```