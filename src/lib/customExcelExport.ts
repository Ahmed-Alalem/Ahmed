import * as ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { format } from 'date-fns';

export const generateCustomExcel = async (customerName: string, ledgerData: any[], hasVat: boolean) => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('كشف حساب', {
        views: [{ rightToLeft: true }] // RTL for Arabic
    });

    // Setup Columns
    const columns = [
        { header: 'الرقم', key: 'index', width: 8 },
        { header: 'رقم السند', key: 'receipt_number', width: 15 },
        { header: 'التاريخ', key: 'date', width: 15 },
        { header: 'نوع المواد', key: 'material', width: 25 },
        { header: 'الكمية(m3)', key: 'qty', width: 12 },
        { header: 'سعر الوحدة (ر.س)', key: 'unit_price', width: 20 },
    ];
    
    if (hasVat) {
        columns.push(
            { header: 'المبيعات قبل الضريبة', key: 'sale_base', width: 20 },
            { header: 'الضريبة 15%', key: 'tax', width: 15 }
        );
    }
    
    columns.push(
        { header: 'إجمالي المبيعات', key: 'sale_total', width: 25 },
        { header: 'الدفعات (ر.س)', key: 'payments', width: 20 },
        { header: 'رقم الشاحنة', key: 'truck', width: 15 },
        { header: 'الرصيد (ر.س)', key: 'balance', width: 20 },
        { header: 'الملاحظات', key: 'notes', width: 35 }
    );
    sheet.columns = columns;

    // Main header row
    const row1 = sheet.getRow(2);
    row1.getCell(1).value = 'إسم العميل';
    row1.getCell(2).value = customerName;
    row1.getCell(4).value = 'التأريخ';
    row1.getCell(5).value = format(new Date(), 'yyyy/MM/dd');
    row1.getCell(11).value = 'اليوم';
    row1.getCell(12).value = format(new Date(), 'EEEE'); // You might need arabic locale here, but it's okay

    // Header styling
    row1.eachCell(cell => {
        cell.font = { bold: true, size: 14 };
    });

    // Real table column titles at row 3
    const row3 = sheet.getRow(3);
    const headers = [
        'الرقم', 'رقم السند', 'التاريخ', 'نوع المواد', 'الكمية(m3)', 'سعر الوحدة (ر.س)'
    ];
    if (hasVat) {
        headers.push('المبيعات قبل الضريبة', 'الضريبة 15%');
    }
    headers.push('إجمالي المبيعات', 'الدفعات (ر.س)', 'رقم الشاحنة', 'الرصيد (ر.س)', 'الملاحظات');                
    row3.values = headers;
    
    row3.eachCell((cell, colNumber) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1F497D' } // Dark blue
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = { top: {style:'thin'}, left: {style:'thin'}, bottom: {style:'thin'}, right: {style:'thin'} };
    });

    let rowIndex = 4;
    let totalQty = 0;
    let totalBase = 0;
    let totalTax = 0;
    let totalSales = 0;
    let totalPayments = 0;

    // Process from oldest to newest (by reversing the screen's newest-first data)
    const chronologicalData = [...ledgerData].reverse();

    const colSales = hasVat ? 9 : 7;
    const colPayments = hasVat ? 10 : 8;
    const colBalance = hasVat ? 12 : 10;                

    chronologicalData.forEach((row, _) => {
        const qty = row.quantityM3 || 0;
        const debit = row.debit || 0;
        const credit = row.credit || 0;
        let unit_price = 0;
        let baseAmount = 0;
        let taxAmount = 0;

        if (debit > 0) {
            totalSales += debit;
            if (hasVat && row.isTaxEnabled) {
                baseAmount = debit / 1.15;
                taxAmount = debit - baseAmount;
            } else {
                baseAmount = debit;
                taxAmount = 0;
            }
            totalBase += baseAmount;
            totalTax += taxAmount;
            unit_price = qty ? baseAmount / qty : 0;
            totalQty += qty;
        }

        if (credit > 0) {
            totalPayments += credit;
        }

        const dataRow = sheet.getRow(rowIndex);
        const dateStr = row.date?.toDate ? format(row.date.toDate(), 'yyyy/MM/dd') : '-';
        
        const rowValues = [
            row.tripIndex || '',
            row.receiptNumber || row.bookNumber || '',
            dateStr,
            row.materialType,
            qty || '',
            unit_price > 0 ? unit_price.toFixed(2) : ''
        ];
        if (hasVat) {
            rowValues.push(baseAmount > 0 ? baseAmount.toFixed(2) : '', taxAmount > 0 ? taxAmount.toFixed(2) : '');
        }
        rowValues.push(
            debit > 0 ? debit.toFixed(2) : '',
            credit > 0 ? credit.toFixed(2) : '',
            row.truckNumber || '',
            row.balance.toFixed(2),
            row.notes || (credit > 0 ? (row.paymentMethod === 'Transfer' ? 'تحويل بنكي' : 'سداد نقدي') : '')
        );
        dataRow.values = rowValues;

        dataRow.eachCell((cell, colNum) => {
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
            cell.border = { top: {style:'thin'}, left: {style:'thin'}, bottom: {style:'thin'}, right: {style:'thin'} };
        });

        if (credit > 0) {
            dataRow.getCell(colPayments).font = { color: { argb: 'FF00B050' }, bold: true }; // Green for payments
        }
        if (debit > 0) {
            dataRow.getCell(colSales).font = { color: { argb: 'FFC00000' }, bold: true }; // Red for sales
        }

        rowIndex++;
    });

    // Add totals row
    rowIndex++;
    const totalRow = sheet.getRow(rowIndex);
    totalRow.getCell(1).value = 'الإجمالي';
    totalRow.getCell(5).value = totalQty > 0 ? totalQty.toFixed(2) : '';
    
    let totalColIndex = 7;
    if (hasVat) {
        totalRow.getCell(totalColIndex++).value = totalBase > 0 ? totalBase.toFixed(2) : '';
        totalRow.getCell(totalColIndex++).value = totalTax > 0 ? totalTax.toFixed(2) : '';
        totalRow.getCell(totalColIndex++).font = { color: { argb: 'FF002060' }, bold: true }; // VAT-specific totals
        totalRow.getCell(totalColIndex-2).font = { color: { argb: 'FF002060' }, bold: true };
    }
    
    totalRow.getCell(colSales).value = totalSales > 0 ? totalSales.toFixed(2) : '';
    totalRow.getCell(colPayments).value = totalPayments > 0 ? totalPayments.toFixed(2) : '';
    totalRow.getCell(hasVat ? 11 : 9).value = 'الرصيد المترصد'; // Adjust column for "Balance" label
    totalRow.getCell(colBalance).value = ledgerData.length ? ledgerData[0].balance.toFixed(2) : '0.00';
    
    totalRow.eachCell((cell, colNumber) => {
        if (colNumber !== colPayments && colNumber !== colSales && colNumber !== colBalance) {
             cell.font = { bold: true };
        }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
    });

    totalRow.getCell(colSales).font = { bold: true };
    totalRow.getCell(colPayments).font = { color: { argb: 'FF00B050' }, bold: true };
    totalRow.getCell(colBalance).font = { color: { argb: 'FFC00000' }, bold: true };

    // Generate blob and download
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveAs(blob, `كشف_حساب_${customerName}_${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
};
