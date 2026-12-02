# Lab Report Writing Guide - RUET 32 Semester

## Cover Page - FIXED (ALWAYS SAME)

**DO NOT MODIFY THE COVER PAGE**

The cover page is identical for ALL lab reports. It contains:

```
--------------------------------------------------
RUET 32 Semester Lab Report
Course: [Course Name]
Lab Number: [Lab #]
Student: [Student Name]
ID: [Student ID]
Date: [Date]
Instructor: [Instructor Name]
--------------------------------------------------
```

**This cover page is ALWAYS the same for every lab report.** Only the Lab Number and Student information should be filled in per report. The layout, font, spacing, and all visual elements must remain exactly the same.

## Body Report Formatting

### General Formatting
- **Font**: Times New Roman
- **Font Size**: 12pt for body text, 14pt for headings
- **Margins**: 1 inch (2.54 cm) on all sides
- **Line Spacing**: Double-spaced throughout
- **Alignment**: Justified
- **Page Numbers**: Top-right header, starting from page 2 (cover page is page 1 but unnumbered)

### Section Structure and Formatting

1. **Title Page** (Page 1)
   - Cover page (fixed, see above)
   - Report title centered

2. **Abstract** (Page 2)
   - Header: "Abstract"
   - 150-250 words summarizing the entire report
   - No indentation for the first line

3. **Nomenclature** (Optional, Page 3)
   - List of symbols and abbreviations used

4. **Introduction** (Page 3+)
   - Header: "Introduction" (bold, 14pt)
   - Background/context of the experiment
   - Objectives/purpose
   - Theoretical principles

5. **Theory** (Page 4+)
   - Header: "Theory" (bold, 14pt)
   - Detailed theoretical analysis
   - Relevant equations
   - derivations

6. **Experimental Setup** (Page 5+)
   - Header: "Experimental Setup" (bold, 14pt)
   - Equipment used
   - Circuit diagrams/figure references
   - Materials and methods

7. **Results** (Page 6+)
   - Header: "Results" (bold, 14pt)
   - Measured data
   - Tables with proper formatting
   - Figures with proper formatting
   - Figure/figure legends

8. **Discussion** (Page 7+)
   - Header: "Discussion" (bold, 14pt)
   - Interpretation of results
   - Comparison with theoretical predictions
   - Error analysis
   - Possible improvements

9. **Conclusion** (Page 8+)
   - Header: "Conclusion" (bold, 14pt)
   - Summary of findings
   - Key takeaways
   - Future work recommendations

10. **References** (Page 9+)
    - Header: "References" (bold, 14pt)
    - IEEE citation format
    - Alphabetical order by author

11. **Appendices** (If applicable)
    - Header: "Appendices" (bold, 14pt)
    - Raw data, additional calculations, etc.

### Citation Style (IEEE Format)
```
[1] Author(s), "Title of the paper," Journal Name, vol. X, no. X, pp. X-X, Month Year.
[2] Author(s), "Title of the paper," Conference Name, Location, Month Year.
```

**In-text citation**: `[1]`, `[2]`, etc.

### Figures and Tables
- **Figures**: Numbered sequentially (Figure 1, Figure 2, etc.)
- **Legends**: Must be placed below the figure
- **Tables**: Numbered sequentially (Table 1, Table 2, etc.)
- **Captions**: Placed above tables, below figures
- **Formatting**: All figures/tables must be readable and clear

### Academic Integrity
- All work must be original or properly cited
- No plagiarism allowed
- All sources must be cited using IEEE format
- Data must be accurately reported
- No fabrication of data

## Lab Report Generation Process

1. **Fixed Cover Page**: Insert the fixed cover page (never modified)
2. **Title Page**: Add report title centered below the cover page
2. **Page 2**: Abstract section
3. **Pages 3+**: Follow the section structure above
4. **Final Review**: Check formatting consistency
5. **Output**: Generate final PDF/document

## Supported Lab Numbers
Currently supported lab numbers: 01, 02, 03, 04 (based on available sessionals)

### Lab Title Mapping:
- Lab 01: Diodes and Rectifiers
- Lab 02: Transistor Characteristics
- Lab 03: Operational Amplifiers
- Lab 04: Digital Logic Circuits

### How to Generate a Lab Report:
1. Select the lab number (1-4)
2. Provide student name and date
3. Provide the lab title
4. The system generates the complete report with:
   - Fixed cover page preserved
   - Consistent formatting throughout
   - Proper section ordering
   - IEEE citation format
   - Proper figure/table formatting

## Integration with SwordCLI
This skill integrates with SwordCLI's persona system:
- `--persona lab_report_writer` activates the lab report mode
- The system automatically applies the fixed cover page
- Consistent formatting is maintained across all generated reports
- The skill can be selected via `/persona lab_report_writer` in the CLI

## Notes for Instructors
- Ensure student information on the cover page is accurate
- The fixed cover page simplifies grading
- Consistent formatting aids in quick assessment
- All reports follow the same academic standards

## Revision History
- **v1.0**: Initial release with 4 lab report templates
- **v1.1**: Added IEEE citation format support
- **v1.2**: Enhanced formatting specifications