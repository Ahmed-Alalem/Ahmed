import * as XLSX from 'xlsx';

/**
 * Exports multiple sheets of data to a single Excel file.
 * @param sheets Array of data objects for each sheet
 * @param fileName Name of the file
 */
export const exportMultiSheetExcel = (sheets: { data: any[], sheetName: string }[], fileName: string) => {
  const workbook = XLSX.utils.book_new();

  sheets.forEach(({ data, sheetName }) => {
    if (data && data.length > 0) {
      const worksheet = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    }
  });

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}_${new Date().toISOString().split('T')[0]}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
