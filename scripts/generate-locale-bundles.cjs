const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const outputRoot = path.join(root, 'locales', 'default');
const pageByComponent = {
  AppShell: 'common',
  PageHeader: 'common',
  ErrorBanner: 'common',
  FormModal: 'common',
  FormField: 'common',
  EmptyState: 'common',
  DashboardPage: 'dashboard',
  MetricCard: 'dashboard',
  RecentOrders: 'dashboard',
  QuickAction: 'dashboard',
  OrdersPage: 'orders',
  PaymentModal: 'orders',
  NewOrderModal: 'orders',
  MenuPage: 'menu',
  OfferForm: 'menu',
  DishForm: 'menu',
  CategoryForm: 'menu',
  TablesPage: 'tables',
  InventoryPage: 'inventory',
  PlatformPage: 'admin',
  SettingsPage: 'settings',
  LocalizationEditor: 'settings',
  LanguageSelector: 'common',
  ThemePicker: 'settings',
  CustomerOrderPage: 'customer',
  CustomerOrderDetailsModal: 'customer',
  OrderDetailsModal: 'orders',
};
const attributeNames = new Set(['alt', 'aria-label', 'description', 'eyebrow', 'label', 'placeholder', 'title']);
const pages = new Map();
const addLabel = (page, value) => {
  const label = value.replace(/\s+/g, ' ').trim();
  if (!label || label.length > 200 || /^(https?:\/\/|\/|#[a-z])/i.test(label)) return;
  const labels = pages.get(page) ?? new Set();
  labels.add(label);
  pages.set(page, labels);
};

function visit(node, page) {
  if (ts.isJsxText(node)) addLabel(page, node.text);
  if (ts.isCallExpression(node) &&
      (node.expression.getText() === 'translate' || node.expression.getText() === 'translateStatic') &&
      node.arguments[0] && (ts.isStringLiteral(node.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(node.arguments[0]))) {
    addLabel(page, node.arguments[0].text);
  }
  if (ts.isJsxAttribute(node) && attributeNames.has(node.name.getText())) {
    if (node.initializer && ts.isStringLiteral(node.initializer)) addLabel(page, node.initializer.text);
    if (node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression &&
        ts.isStringLiteral(node.initializer.expression)) addLabel(page, node.initializer.expression.text);
  }
  ts.forEachChild(node, (child) => visit(child, page));
}

for (const relativePath of [
  'client/src/App.tsx',
  'client/src/components/ThemePicker.tsx',
  'client/src/pages/AuthPages.tsx',
  'client/src/pages/settings/LocalizationEditor.tsx',
  'client/src/pages/admin/PlatformPage.tsx',
  'client/src/pages/customer/CustomerOrderPage.tsx',
  'client/src/components/LanguageSelector.tsx',
]) {
  const fullPath = path.join(root, relativePath);
  const source = ts.createSourceFile(fullPath, fs.readFileSync(fullPath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const statement of source.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body) continue;
    const page = relativePath.endsWith('AuthPages.tsx') ? 'auth' : pageByComponent[statement.name.text];
    if (page) visit(statement.body, page);
  }
}

for (const label of ['Overview', 'Orders', 'Menu', 'Tables', 'Inventory', 'Platform']) addLabel('common', label);
for (const label of ['Pending', 'Preparing', 'Ready', 'Served', 'Completed', 'Cancelled']) {
  addLabel('orders', label);
  addLabel('customer', label);
}
for (const label of ['Available', 'Occupied', 'Reserved', 'Unavailable']) addLabel('tables', label);
for (const label of [
  'This menu link is missing its restaurant location. Please scan the QR code again.',
  'Add something delicious to your order first.',
  'Remove one',
  'Add one',
]) addLabel('customer', label);
for (const label of [
  'Thyme', 'Aurora', 'Glossy', 'Ocean', 'Sunset', 'Midnight', 'Sunrise', 'Custom',
  'Warm and natural', 'Cool and calm', 'Bright and polished', 'Fresh coastal blues',
  'Golden-hour warmth', 'A refined dark look', 'Orange, yellow, and pink gradient', 'Choose your own colors',
  'Navigation and shared labels', 'Dashboard', 'Orders', 'Menu', 'Tables',
  'Inventory', 'Platform administration', 'Settings', 'Customer ordering',
  'Sign-in and registration', 'Storefront theme', 'Primary color', 'Accent color',
  'Page background', 'Active', 'Suspended', 'Cancelled',
]) addLabel('settings', label);
for (const label of [
  'THE COMMUNITY', 'Restaurant tenants', 'total', 'Add restaurant',
  'Restaurant name', 'Owner name', 'Owner email', 'Temporary password',
  'At least 12 characters with lowercase, uppercase, and a number. Ask the owner to change it after signing in.',
  'Initial storefront theme', 'Creating…', 'Create restaurant and owner',
  'Business', 'Status', 'Branches', 'People', 'Joined', 'Suspend', 'Reactivate',
  'No restaurants have joined yet.', 'Thyme', 'Aurora', 'Glossy', 'Ocean',
  'Sunset', 'Midnight', 'Sunrise', 'Custom', 'Warm and natural', 'Cool and calm',
  'Bright and polished', 'Fresh coastal blues', 'Golden-hour warmth',
  'A refined dark look', 'Orange, yellow, and pink gradient', 'Choose your own colors', 'Storefront theme',
  'Primary color', 'Accent color', 'Page background',
  'Restaurant and owner account created. Share the temporary password securely with the owner.',
]) addLabel('admin', label);

const marathi = {
  'Overview': 'आढावा',
  'Orders': 'ऑर्डर्स',
  'Menu': 'मेनू',
  'Tables': 'टेबल्स',
  'Inventory': 'साठा',
  'Platform': 'प्लॅटफॉर्म',
  'Settings': 'सेटिंग्ज',
  'Workspace': 'कार्यस्थान',
  'Sign in': 'साइन इन',
  'Sign out': 'साइन आउट',
  'Email address': 'ईमेल पत्ता',
  'Password': 'पासवर्ड',
  'Forgot password?': 'पासवर्ड विसरलात?',
  'Save': 'जतन करा',
  'Cancel': 'रद्द करा',
  'Close': 'बंद करा',
  'Search': 'शोधा',
  'Today’s sales': 'आजची विक्री',
  'Orders today': 'आजचे ऑर्डर्स',
  'Open orders': 'सुरू असलेले ऑर्डर्स',
  'Recent orders': 'अलीकडील ऑर्डर्स',
  'View all': 'सर्व पहा',
  'New order': 'नवीन ऑर्डर',
  'Take an order': 'ऑर्डर नोंदवा',
  'Your quick actions': 'जलद कृती',
  'Your menu': 'तुमचा मेनू',
  'Add dish': 'पदार्थ जोडा',
  'Add category': 'विभाग जोडा',
  'Add offer': 'ऑफर जोडा',
  'Add a category': 'विभाग जोडा',
  'Add a dish': 'पदार्थ जोडा',
  'Add a table': 'टेबल जोडा',
  'Add stock': 'साठा जोडा',
  'Ingredient': 'साहित्य',
  'Unit': 'एकक',
  'On hand': 'उपलब्ध',
  'Low stock at': 'कमी साठ्याची मर्यादा',
  'Stock status': 'साठ्याची स्थिती',
  'Running low': 'साठा कमी आहे',
  'In good shape': 'साठा पुरेसा आहे',
  'Taxes & receipts': 'कर आणि पावत्या',
  'Change password': 'पासवर्ड बदला',
  'Your profile': 'तुमची प्रोफाइल',
  'Create customer account': 'ग्राहक खाते तयार करा',
  'Already have an account? Sign in': 'आधीच खाते आहे? साइन इन करा',
  'Your order': 'तुमची ऑर्डर',
  'Dine in': 'इथेच जेवा',
  'Takeaway': 'पार्सल',
  'Place your order': 'ऑर्डर द्या',
  'Subtotal': 'एकूण',
  'Your recent orders': 'तुमच्या अलीकडील ऑर्डर्स',
  'This menu link is missing its restaurant location. Please scan the QR code again.': 'या मेनू लिंकवर रेस्टॉरंटचे ठिकाण नाही. कृपया QR कोड पुन्हा स्कॅन करा.',
  'Add something delicious to your order first.': 'आधी तुमच्या ऑर्डरमध्ये काहीतरी स्वादिष्ट जोडा.',
  'Remove one': 'एक कमी करा',
  'Add one': 'एक जोडा',
  'Warm and natural': 'उबदार आणि नैसर्गिक',
  'Cool and calm': 'शांत आणि थंड',
  'Bright and polished': 'उजळ आणि आकर्षक',
  'Fresh coastal blues': 'ताजे समुद्री निळे',
  'Golden-hour warmth': 'संध्याकाळची उबदार छटा',
  'A refined dark look': 'सुंदर गडद शैली',
  'Choose your own colors': 'तुमचे रंग निवडा',
  'Add restaurant': 'रेस्टॉरंट जोडा',
  'Restaurant name': 'रेस्टॉरंटचे नाव',
  'Owner name': 'मालकाचे नाव',
  'Owner email': 'मालकाचा ईमेल',
  'Temporary password': 'तात्पुरता पासवर्ड',
  'Initial storefront theme': 'प्रारंभिक स्टोअरफ्रंट थीम',
  'Create restaurant and owner': 'रेस्टॉरंट आणि मालक तयार करा',
  'Business': 'व्यवसाय',
  'Status': 'स्थिती',
  'Branches': 'शाखा',
  'People': 'लोक',
  'Joined': 'सामील झाले',
  'Suspend': 'निलंबित करा',
  'Reactivate': 'पुन्हा सक्रिय करा',
};

const files = [];
for (const [page, values] of pages) {
  const labels = [...values].sort((a, b) => a.localeCompare(b));
  for (const locale of ['en', 'mr']) {
    const bundle = Object.fromEntries(labels.map((label) => [label, locale === 'mr' ? (marathi[label] ?? label) : label]));
    const target = path.join(outputRoot, locale, `${page}.json`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
    files.push(target);
  }
}
console.log(`Generated ${files.length} page locale bundles.`);
