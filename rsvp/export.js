(function () {
    'use strict';

    var headers = ['Name', 'Event', 'Attending', 'Additional Guests', 'Notes', 'Event ID', 'Submitted at (UK time)'];

    // Storage keeps ISO; people read London time (GMT in winter, BST in summer).
    function ukDateTime(value) {
        var date = value ? new Date(value) : null;
        if (!date || isNaN(date.getTime())) return '';
        var byType = {};
        new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/London', day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(date).forEach(function (part) { byType[part.type] = part.value; });
        return byType.day + '/' + byType.month + '/' + byType.year + ' ' + byType.hour + ':' + byType.minute;
    }

    function rows(replies) {
        var dishes = [];
        replies.forEach(function (reply) {
            [reply.menu || []].concat(reply.guestMenus || []).forEach(function (menu) {
                menu.forEach(function (item) {
                    if (!dishes.some(function (dish) { return dish.course === item.course && dish.choice === item.choice; })) {
                        dishes.push({ course: item.course, choice: item.choice });
                    }
                });
            });
        });
        var table = [['Name', 'Group', 'Event', 'Attending', 'Additional Guests']
            .concat(dishes.map(function (dish) { return dish.course + ': ' + dish.choice; }),
                headers.slice(4))];
        var totals = new Map();
        replies.forEach(function (reply, index) {
            var group = 'Group ' + (index + 1);
            var eventKey = reply.eventId || 'unassigned:' + (reply.event || '');
            if (!totals.has(eventKey)) totals.set(eventKey, { event: reply.event || eventKey, eventId: reply.eventId || '',
                yes: dishes.map(function () { return 0; }), maybe: dishes.map(function () { return 0; }) });
            var eventTotals = totals.get(eventKey);
            var plates = [{ name: reply.name, menu: reply.menu || [] }];
            var guestCount = Math.max(reply.guests || 0, (reply.guestNames || []).length, (reply.guestMenus || []).length);
            for (var n = 0; n < guestCount; n++) {
                plates.push({ name: (reply.guestNames || [])[n] || 'Guest ' + (n + 1) + ' of ' + reply.name,
                    menu: (reply.guestMenus || [])[n] || [] });
            }
            plates.forEach(function (plate, plateIndex) {
                var choices = dishes.map(function (dish, dishIndex) {
                    var selected = plate.menu.some(function (item) { return item.course === dish.course && item.choice === dish.choice; });
                    if (selected && (reply.attending === 'yes' || reply.attending === 'maybe')) eventTotals[reply.attending][dishIndex]++;
                    return selected ? 'X' : '';
                });
                table.push([plate.name, group, reply.event, reply.attending === 'yes' ? 'Yes' : reply.attending === 'maybe' ? 'Maybe' : 'No',
                    plateIndex === 0 ? reply.guests : ''].concat(choices,
                    [plateIndex === 0 ? reply.notes || '' : '', reply.eventId || '', ukDateTime(reply.createdAt)]));
            });
        });
        if (dishes.length) totals.forEach(function (eventTotals) {
            ['yes', 'maybe'].forEach(function (status) {
                table.push([status === 'yes' ? 'Confirmed total' : 'Maybe total', '', eventTotals.event, '', '']
                    .concat(eventTotals[status], ['', eventTotals.eventId, '']));
            });
        });
        return table;
    }

    // Catering totals: how many of each dish, counting every plate (respondent and additional guests) for Yes or Maybe replies.
    function menuTotals(groups) {
        var table = [['Event', 'Course', 'Dish', 'Going', 'Maybe', 'Total']];
        groups.forEach(function (group) {
            var counts = new Map();
            group.replies.forEach(function (reply) {
                [reply.menu || []].concat(reply.guestMenus || []).forEach(function (menu) { menu.forEach(function (item) {
                    var key = item.course + '\u0000' + item.choice;
                    if (!counts.has(key)) counts.set(key, { course: item.course, dish: item.choice, yes: 0, maybe: 0 });
                    var entry = counts.get(key);
                    if (reply.attending === 'yes') entry.yes++;
                    else if (reply.attending === 'maybe') entry.maybe++;
                }); });
            });
            counts.forEach(function (entry) {
                table.push([group.title, entry.course, entry.dish, entry.yes, entry.maybe, entry.yes + entry.maybe]);
            });
        });
        return table.length > 1 ? table : null;
    }

    // On-screen totals: headcount and how many of each dish, per event, counting every plate for Yes and Maybe replies.
    function summary(replies) {
        var result = { replied: replies.length, yes: 0, maybe: 0, no: 0, peopleYes: 0, peopleMaybe: 0, courses: [] };
        var courseMap = new Map();
        replies.forEach(function (reply) {
            if (reply.attending === 'yes') { result.yes++; result.peopleYes += 1 + (reply.guests || 0); }
            else if (reply.attending === 'maybe') { result.maybe++; result.peopleMaybe += 1 + (reply.guests || 0); }
            else { result.no++; return; }
            [reply.menu || []].concat(reply.guestMenus || []).forEach(function (menu) {
                menu.forEach(function (item) {
                    if (!courseMap.has(item.course)) {
                        var course = { course: item.course, dishes: [], byDish: new Map() };
                        courseMap.set(item.course, course);
                        result.courses.push(course);
                    }
                    var entry = courseMap.get(item.course);
                    if (!entry.byDish.has(item.choice)) {
                        var dish = { dish: item.choice, yes: 0, maybe: 0, total: 0 };
                        entry.byDish.set(item.choice, dish);
                        entry.dishes.push(dish);
                    }
                    var counts = entry.byDish.get(item.choice);
                    counts[reply.attending]++;
                    counts.total++;
                });
            });
        });
        result.courses.forEach(function (course) { delete course.byDish; });
        return result;
    }

    function element(tag, text, parent) {
        var node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        if (parent) parent.appendChild(node);
        return node;
    }

    // Fills a container with one totals block per event.
    function renderTotals(container, replies) {
        container.replaceChildren();
        var groups = new Map();
        replies.forEach(function (reply) {
            var key = reply.eventId || 'unassigned';
            if (!groups.has(key)) groups.set(key, { title: reply.event || key, replies: [] });
            groups.get(key).replies.push(reply);
        });
        if (!groups.size) { element('p', 'No replies yet.', container); return; }
        groups.forEach(function (group) {
            var data = summary(group.replies);
            element('h3', group.title + ' — meal sheet', container);
            element('p', data.replied + ' replied · ' + data.yes + ' going · ' + data.maybe + ' maybe · ' + data.no + ' not going. ' +
                'People confirmed (including additional guests): ' + data.peopleYes +
                (data.peopleMaybe ? ' · plus ' + data.peopleMaybe + ' if all maybes come' : '') + '.', container);
            if (!data.courses.length) { element('p', 'No meal choices recorded.', container); return; }
            element('h4', 'Totals to order', container);
            data.courses.forEach(function (course) {
                var table = element('table', undefined, container);
                table.className = 'host-table';
                var head = element('tr', undefined, element('thead', undefined, table));
                [course.course, 'Confirmed', 'Maybe', 'Needed'].forEach(function (label) { element('th', label, head); });
                var body = element('tbody', undefined, table);
                course.dishes.forEach(function (dish) {
                    var row = element('tr', undefined, body);
                    [dish.dish, dish.yes, dish.maybe, dish.total].forEach(function (value) { element('td', String(value), row); });
                });
                var totalRow = element('tr', undefined, body);
                [course.course + ' total', course.dishes.reduce(function (n, d) { return n + d.yes; }, 0),
                    course.dishes.reduce(function (n, d) { return n + d.maybe; }, 0),
                    course.dishes.reduce(function (n, d) { return n + d.total; }, 0)].forEach(function (value) {
                    element('th', String(value), totalRow);
                });
            });
            element('h4', 'Who is eating what', container);
            var courseNames = data.courses.map(function (course) { return course.course; });
            var parties = group.replies.filter(function (reply) { return reply.attending !== 'no'; })
                .sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); });
            parties.forEach(function (reply, index) {
                var plates = [{ who: reply.name, menu: reply.menu || [] }];
                for (var n = 0; n < (reply.guests || 0); n++) {
                    plates.push({ who: (reply.guestNames || [])[n] || 'Guest ' + (n + 1) + ' of ' + reply.name, menu: (reply.guestMenus || [])[n] || [] });
                }
                var title = 'Group ' + (index + 1) + ' · ' + plates.length + (plates.length === 1 ? ' dinner' : ' dinners') +
                    (reply.attending === 'maybe' ? ' (maybe)' : '');
                element('h5', title, container);
                var table = element('table', undefined, container);
                table.className = 'host-table';
                var head = element('tr', undefined, element('thead', undefined, table));
                ['Name'].concat(courseNames).forEach(function (label) { element('th', label, head); });
                var body = element('tbody', undefined, table);
                plates.forEach(function (plate) {
                    var row = element('tr', undefined, body);
                    element('td', plate.who, row);
                    courseNames.forEach(function (course) {
                        var pick = plate.menu.filter(function (item) { return item.course === course; })[0];
                        element('td', pick ? pick.choice : '—', row);
                    });
                });
            });
        });
    }

    function csv(replies) {
        return '\ufeff' + rows(replies).map(function (row) {
            return row.map(function (value) {
                var text = String(value == null ? '' : value);
                // Quoting alone does not prevent spreadsheet formula injection.
                if (/^\s*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
                return '"' + text.replace(/"/g, '""') + '"';
            }).join(',');
        }).join('\r\n') + '\r\n';
    }

    function xml(value) {
        return Array.from(String(value == null ? '' : value)).filter(function (character) {
            var code = character.codePointAt(0);
            return code === 9 || code === 10 || code === 13 ||
                (code >= 32 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || code >= 0x10000;
        }).join('').replace(/[&<>"']/g, function (character) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[character];
        });
    }

    function sheet(tableRows) {
        return '<?xml version="1.0" encoding="UTF-8"?>' +
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
            tableRows.map(function (row) {
                return '<row>' + row.map(function (value) {
                    // Inline strings keep guest-supplied values as text, never formulas.
                    return typeof value === 'number' ? '<c><v>' + value + '</v></c>' :
                        '<c t="inlineStr"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>';
                }).join('') + '</row>';
            }).join('') + '</sheetData></worksheet>';
    }

    function zip(files) {
        var encoder = new TextEncoder();
        var parts = [];
        var directory = [];
        var offset = 0;
        var directorySize = 0;
        if (files.length > 65535) throw new Error('Too many events for one workbook.');
        files.forEach(function (file) {
            var name = encoder.encode(file[0]);
            var data = encoder.encode(file[1]);
            var crc = 0xffffffff;
            data.forEach(function (byte) {
                crc ^= byte;
                for (var bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
            });
            crc = (crc ^ 0xffffffff) >>> 0;
            var local = new Uint8Array(30 + name.length);
            var view = new DataView(local.buffer);
            view.setUint32(0, 0x04034b50, true);
            view.setUint16(4, 20, true);
            view.setUint16(6, 0x0800, true);
            view.setUint16(12, 33, true);
            view.setUint32(14, crc, true);
            view.setUint32(18, data.length, true);
            view.setUint32(22, data.length, true);
            view.setUint16(26, name.length, true);
            local.set(name, 30);
            var central = new Uint8Array(46 + name.length);
            view = new DataView(central.buffer);
            view.setUint32(0, 0x02014b50, true);
            view.setUint16(4, 20, true);
            view.setUint16(6, 20, true);
            view.setUint16(8, 0x0800, true);
            view.setUint16(14, 33, true);
            view.setUint32(16, crc, true);
            view.setUint32(20, data.length, true);
            view.setUint32(24, data.length, true);
            view.setUint16(28, name.length, true);
            view.setUint32(42, offset, true);
            central.set(name, 46);
            parts.push(local, data);
            directory.push(central);
            offset += local.length + data.length;
            directorySize += central.length;
        });
        var end = new Uint8Array(22);
        var view = new DataView(end.buffer);
        view.setUint32(0, 0x06054b50, true);
        view.setUint16(8, files.length, true);
        view.setUint16(10, files.length, true);
        view.setUint32(12, directorySize, true);
        view.setUint32(16, offset, true);
        return new Blob(parts.concat(directory, [end]));
    }

    function workbook(invitations, replies) {
        var groups = new Map();
        invitations.forEach(function (item) { groups.set(item.id, { title: item.title, invitesSent: item.invitesSent || 0, replies: [] }); });
        replies.forEach(function (reply) {
            var id = reply.eventId || '';
            if (!groups.has(id)) groups.set(id, { title: id ? reply.event || id : 'Unassigned', replies: [] });
            groups.get(id).replies.push(reply);
        });
        if (!groups.size) groups.set('', { title: 'Unassigned', replies: [] });
        var used = new Set();
        var sheets = [];
        var files = [];
        var summary = [['Event', 'Invites sent', 'Replied', 'Going', 'Maybe', 'Not going', 'Awaiting reply']];
        groups.forEach(function (group) {
            var base = String(group.title || 'Event').replace(/[\\/*?:[\]\u0000-\u001f]/g, ' ').trim()
                .replace(/^'+|'+$/g, '').slice(0, 31).replace(/'+$/g, '') || 'Event';
            var name = base;
            var suffix = 1;
            while (used.has(name.toLowerCase()) || name.toLowerCase() === 'history' || name.toLowerCase() === 'summary' || name.toLowerCase() === 'menu totals') {
                var ending = ' (' + (++suffix) + ')';
                name = base.slice(0, 31 - ending.length) + ending;
            }
            used.add(name.toLowerCase());
            var index = sheets.length + 1;
            sheets.push('<sheet name="' + xml(name) + '" sheetId="' + index + '" r:id="rId' + index + '"/>');
            files.push(['xl/worksheets/sheet' + index + '.xml', sheet(rows(group.replies))]);
            var count = function (value) { return group.replies.filter(function (r) { return r.attending === value; }).length; };
            summary.push([group.title, group.invitesSent || 0, group.replies.length, count('yes'), count('maybe'), count('no'),
                Math.max((group.invitesSent || 0) - group.replies.length, 0)]);
        });
        var totals = menuTotals(groups);
        if (totals) {
            var totalsIndex = sheets.length + 1;
            sheets.push('<sheet name="Menu totals" sheetId="' + totalsIndex + '" r:id="rId' + totalsIndex + '"/>');
            files.push(['xl/worksheets/sheet' + totalsIndex + '.xml', sheet(totals)]);
        }
        var summaryIndex = sheets.length + 1;
        sheets.push('<sheet name="Summary" sheetId="' + summaryIndex + '" r:id="rId' + summaryIndex + '"/>');
        files.push(['xl/worksheets/sheet' + summaryIndex + '.xml', sheet(summary)]);
        var ns = 'http://schemas.openxmlformats.org/';
        var relationships = files.map(function (_, index) {
            return '<Relationship Id="rId' + (index + 1) + '" Type="' + ns +
                'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (index + 1) + '.xml"/>';
        }).join('');
        var types = files.map(function (file) {
            return '<Override PartName="/' + file[0] + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        }).join('');
        files.push(
            ['[Content_Types].xml', '<Types xmlns="' + ns + 'package/2006/content-types">' +
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                '<Default Extension="xml" ContentType="application/xml"/>' +
                '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + types + '</Types>'],
            ['_rels/.rels', '<Relationships xmlns="' + ns + 'package/2006/relationships">' +
                '<Relationship Id="rId1" Type="' + ns + 'officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
            ['xl/workbook.xml', '<workbook xmlns="' + ns + 'spreadsheetml/2006/main" xmlns:r="' + ns +
                'officeDocument/2006/relationships"><sheets>' + sheets.join('') + '</sheets></workbook>'],
            ['xl/_rels/workbook.xml.rels', '<Relationships xmlns="' + ns + 'package/2006/relationships">' + relationships + '</Relationships>']
        );
        return zip(files);
    }

    function download(content, filename, type) {
        var url = URL.createObjectURL(new Blob([content], { type: type }));
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    window.RSVPExport = { csv: csv, workbook: workbook, download: download, summary: summary, renderTotals: renderTotals };
})();
