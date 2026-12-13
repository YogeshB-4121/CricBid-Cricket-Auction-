const PDFDocument = require('pdfkit');
const { getTeamSquad } = require('./roomService');
const { formatLakhs } = require('./utils');

async function generateSquadPdfBuffer(roomCode, teamId) {
  const data = await getTeamSquad(roomCode, teamId);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header Banner
    doc.rect(0, 0, doc.page.width, 105).fill('#0b1324');
    doc.fillColor('#fbbf24').fontSize(11).font('Helvetica-Bold').text('CRICBID ARENA • OFFICIAL SQUAD DOSSIER', 45, 26);
    doc.fillColor('#ffffff').fontSize(22).font('Helvetica-Bold').text(data.team.teamName, 45, 44);
    doc.fillColor('#94a3b8').fontSize(10).font('Helvetica').text(
      `Room: ${data.room.roomName} (${data.room.roomCode})   •   Captain: ${data.team.captainName}`,
      45,
      75
    );

    // Purse Summary Boxes
    doc.moveDown(2.5);
    const boxY = 124;
    const boxW = 120;
    const cards = [
      { label: 'INITIAL PURSE', value: formatLakhs(data.team.startingPurseLakhs) },
      { label: 'TOTAL SPENT', value: formatLakhs(data.team.totalSpendingLakhs) },
      { label: 'REMAINING PURSE', value: formatLakhs(data.team.remainingPurseLakhs) },
      { label: 'PLAYERS BOUGHT', value: String(data.team.playersPurchasedCount) },
    ];
    cards.forEach((c, idx) => {
      const x = 45 + idx * (boxW + 10);
      doc.roundedRect(x, boxY, boxW, 52, 6).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.fillColor('#64748b').fontSize(8).font('Helvetica-Bold').text(c.label, x + 10, boxY + 10);
      doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text(c.value, x + 10, boxY + 26);
    });

    // Role-wise breakdown
    let cursorY = 196;
    doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text('Role-Wise Breakdown', 45, cursorY);
    cursorY += 20;
    const roles = ['Batter', 'Bowler', 'All-Rounder', 'Batter-Wicketkeeper'];
    const summaryLine = roles.map((r) => `${r}: ${data.roleBreakdown[r].length}`).join('   |   ');
    doc.fillColor('#334155').fontSize(10).font('Helvetica').text(summaryLine, 45, cursorY);

    // Squad Table
    cursorY += 28;
    doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text('Purchased Squad', 45, cursorY);
    cursorY += 20;

    // Table Header
    doc.rect(45, cursorY, doc.page.width - 90, 24).fill('#0f172a');
    doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold');
    doc.text('#', 53, cursorY + 7, { width: 24 });
    doc.text('PLAYER NAME', 80, cursorY + 7, { width: 190 });
    doc.text('ROLE', 275, cursorY + 7, { width: 120 });
    doc.text('BASE PRICE', 400, cursorY + 7, { width: 70 });
    doc.text('SOLD PRICE', 475, cursorY + 7, { width: 75 });
    cursorY += 24;

    if (data.squad.length === 0) {
      doc.fillColor('#64748b').fontSize(10).font('Helvetica').text('No players purchased yet.', 53, cursorY + 12);
    } else {
      data.squad.forEach((p, idx) => {
        if (cursorY > 740) {
          doc.addPage();
          cursorY = 50;
        }
        const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(45, cursorY, doc.page.width - 90, 24).fill(rowBg);
        doc.fillColor('#0f172a').fontSize(9.5).font('Helvetica');
        doc.text(String(idx + 1), 53, cursorY + 7, { width: 24 });
        doc.font('Helvetica-Bold').text(p.playerName, 80, cursorY + 7, { width: 190 });
        doc.font('Helvetica').text(p.role, 275, cursorY + 7, { width: 120 });
        doc.text(formatLakhs(p.basePriceLakhs), 400, cursorY + 7, { width: 70 });
        doc.font('Helvetica-Bold').fillColor('#047857').text(formatLakhs(p.purchasePriceLakhs), 475, cursorY + 7, { width: 75 });
        cursorY += 24;
      });
    }

    doc.end();
  });
}

function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function generateTeamReportCsv(roomCode, teamId) {
  const data = await getTeamSquad(roomCode, teamId);
  const lines = [
    ['CricBid Arena Team Report'],
    ['Auction Room', `${data.room.roomName} (${data.room.roomCode})`],
    ['Team Name', data.team.teamName],
    ['Captain Name', data.team.captainName],
    ['Initial Purse', formatLakhs(data.team.startingPurseLakhs)],
    ['Total Spending', formatLakhs(data.team.totalSpendingLakhs)],
    ['Remaining Purse', formatLakhs(data.team.remainingPurseLakhs)],
    ['Players Purchased', data.team.playersPurchasedCount],
    [],
    ['#', 'Player Name', 'Role', 'Nationality', 'Base Price', 'Purchase Price', 'Acquired At'],
  ];

  data.squad.forEach((p, idx) => {
    lines.push([
      idx + 1,
      p.playerName,
      p.role,
      p.nationality || '-',
      formatLakhs(p.basePriceLakhs),
      formatLakhs(p.purchasePriceLakhs),
      p.acquiredAt ? new Date(p.acquiredAt).toISOString() : '-',
    ]);
  });

  return lines.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}

module.exports = {
  generateSquadPdfBuffer,
  generateTeamReportCsv,
};
