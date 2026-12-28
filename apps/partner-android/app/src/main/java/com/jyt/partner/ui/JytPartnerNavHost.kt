package com.jyt.partner.ui

import com.jyt.partner.models.OrderKind
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.filled.ReceiptLong

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddBox
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.jyt.partner.api.PartnerApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Checkroom
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Timeline
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Checkroom
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Timeline
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItemDefaults
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import androidx.navigation.compose.rememberNavController
import com.jyt.partner.AuthViewModel
import com.jyt.partner.R
import com.jyt.partner.push.PushManager

/** Top-level routes — login vs the tabbed partner area, plus detail pushes. */
object Routes {
    const val LOGIN = "login"
    const val SIGNUP = "signup"
    const val MAIN = "main"
    const val ORDER = "order/{orderId}"
    const val SALE = "sale/{orderId}"
    const val RUN = "run/{runId}"
    const val DESIGN = "design/{designId}"
    const val INVENTORY_ORDER = "inventory/{orderId}"
    const val INCOMING = "incoming"
    const val INCOMING_ORDER = "incoming/{orderId}"
    const val PAYMENTS = "payments?runId={runId}"
    const val PAYMENT = "payment/{submissionId}"
    const val REQUEST_PAYMENT = "payments/request?runId={runId}"
    const val TASK = "task/{taskId}"
    const val FOLDER = "folder/{folderId}"
    const val ALBUM_REVIEW = "album-review/{linkId}"
    const val PLAN = "plan"
    const val TWO_STEP = "two-step"
    const val ASKS = "asks"
    const val NOTIFICATIONS = "notifications"
    // #2717 — reached from Home and the (+) action sheet.
    const val DESIGNS = "designs"
    const val INVENTORY_ORDERS = "inventory-orders"
    const val PRODUCTS = "products"
    const val ADD_PRODUCT = "products/add"
    // #2992 steps on the phone, beside the quick form.
    const val ADD_PRODUCT_ADVANCED = "products/add-advanced"
    // Open an existing product and edit it; one variant of it.
    const val PRODUCT = "products/{productId}"
    const val PRODUCT_VARIANT = "products/{productId}/variants/{variantId}"
    const val CREATE_STORE = "store/create"
    const val ASSISTANT = "assistant"
    // #2856 — one buying request, from Orders → Requests.
    const val ENQUIRY = "enquiry/{enquiryId}"
    // #2856 — a supplier sends a quote on that request, in the app.
    const val ENQUIRY_QUOTE = "enquiry/{enquiryId}/quote"
    // #1389 — one of my quotes, from Orders → Quotes & requests.
    const val QUOTE = "quote/{quoteId}"

    fun product(id: String) = "products/$id"
    fun productVariant(productId: String, variantId: String) = "products/$productId/variants/$variantId"
    fun order(id: String) = "order/$id"
    fun sale(id: String) = "sale/$id"
    fun run(id: String) = "run/$id"
    fun design(id: String) = "design/$id"
    fun inventoryOrder(id: String) = "inventory/$id"
    fun incomingOrder(id: String) = "incoming/$id"
    fun payments(runId: String? = null) = if (runId == null) "payments" else "payments?runId=$runId"
    fun payment(id: String) = "payment/$id"
    fun requestPayment(runId: String? = null) =
        if (runId == null) "payments/request" else "payments/request?runId=$runId"
    fun task(id: String) = "task/$id"
    fun folder(id: String) = "folder/$id"
    fun enquiry(id: String) = "enquiry/$id"
    fun enquiryQuote(id: String) = "enquiry/$id/quote"
    fun quote(id: String) = "quote/$id"
}

@Composable
fun JytPartnerNavHost(auth: AuthViewModel) {
    val state by auth.state.collectAsState()

    when (state) {
        // Session restore in flight — the system splash normally covers
        // this; the gate is the fallback (and holds the retry button).
        AuthViewModel.State.Restoring -> RestoringGate(onRetry = null)
        AuthViewModel.State.RestoreFailed -> RestoringGate(onRetry = { auth.retryRestore() })
        else -> {
            // A fresh NavHost per session class change (signed-in vs not)
            // so startDestination is only ever computed once the session is
            // RESOLVED — never mid-restore, so a cold start with a stored
            // token can't strand the user on the login screen.
            val startSignedIn = state is AuthViewModel.State.SignedIn
            key(startSignedIn) {
                val navController = rememberNavController()
                val uriHandler = androidx.compose.ui.platform.LocalUriHandler.current
                val pendingTarget by PushManager.pendingTarget.collectAsState()
                LaunchedEffect(pendingTarget, state) {
                    val target = pendingTarget ?: return@LaunchedEffect
                    if (state is AuthViewModel.State.SignedIn) {
                        PushManager.offerTarget(null)
                        openTarget(navController, uriHandler, target)
                    }
                }

                NavHost(
                    navController = navController,
                    startDestination = if (startSignedIn) Routes.MAIN else Routes.LOGIN,
                ) {
                    composable(Routes.LOGIN) {
                        LoginScreen(
                            auth = auth,
                            onCreateAccount = { navController.navigate(Routes.SIGNUP) },
                        )
                    }
                    composable(Routes.SIGNUP) {
                        SignUpScreen(auth = auth, onBack = { navController.popBackStack() })
                    }
                    composable(Routes.MAIN) {
                        // #2717 — first-run onboarding before the tabs.
                        OnboardingGate(auth = auth) {
                            MainScaffold(auth = auth, navController = navController)
                        }
                    }
                    composable(Routes.ORDER) { entry ->
                        val orderId = entry.arguments?.getString("orderId").orEmpty()
                        OrderDetailScreen(
                            auth = auth,
                            orderId = orderId,
                            onOpenRun = { runId -> navController.navigate(Routes.run(runId)) },
                            onOpenDesign = { designId -> navController.navigate(Routes.design(designId)) },
                            onRequestPayment = { runId -> navController.navigate(Routes.payments(runId)) },
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.SALE) { entry ->
                        val orderId = entry.arguments?.getString("orderId").orEmpty()
                        ListWithBack("Order", onBack = { navController.popBackStack() }) {
                            SalesOrderDetailScreen(orderId = orderId)
                        }
                    }
                    composable(Routes.ENQUIRY) { entry ->
                        val enquiryId = entry.arguments?.getString("enquiryId").orEmpty()
                        ListWithBack("Buying request", onBack = { navController.popBackStack() }) {
                            EnquiryDetailScreen(
                                enquiryId = enquiryId,
                                onMakeQuote = { navController.navigate(Routes.enquiryQuote(enquiryId)) },
                                onViewQuote = { id -> navController.navigate(Routes.quote(id)) },
                            )
                        }
                    }
                    composable(Routes.ENQUIRY_QUOTE) { entry ->
                        val enquiryId = entry.arguments?.getString("enquiryId").orEmpty()
                        ListWithBack("Send a quote", onBack = { navController.popBackStack() }) {
                            EnquiryQuoteScreen(
                                enquiryId = enquiryId,
                                onSent = { quoteId ->
                                    // Back from the new quote lands on the request, not the form.
                                    navController.navigate(Routes.quote(quoteId)) {
                                        popUpTo(Routes.ENQUIRY_QUOTE) { inclusive = true }
                                    }
                                },
                            )
                        }
                    }
                    composable(Routes.QUOTE) { entry ->
                        val quoteId = entry.arguments?.getString("quoteId").orEmpty()
                        ListWithBack("Quote", onBack = { navController.popBackStack() }) {
                            QuoteDetailScreen(quoteId = quoteId)
                        }
                    }
                    composable(Routes.RUN) { entry ->
                        val runId = entry.arguments?.getString("runId").orEmpty()
                        RunDetailScreen(
                            runId = runId,
                            onOpenDesign = { designId -> navController.navigate(Routes.design(designId)) },
                            onRequestPayment = { id -> navController.navigate(Routes.payments(id)) },
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.DESIGN) { entry ->
                        val designId = entry.arguments?.getString("designId").orEmpty()
                        DesignDetailScreen(
                            designId = designId,
                            onOpenRun = { runId -> navController.navigate(Routes.run(runId)) },
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.INVENTORY_ORDER) { entry ->
                        val orderId = entry.arguments?.getString("orderId").orEmpty()
                        InventoryOrderDetailScreen(
                            orderId = orderId,
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.DESIGNS) {
                        ListWithBack("Designs", onBack = { navController.popBackStack() }) {
                            DesignsScreen(onOpenDesign = { id -> navController.navigate(Routes.design(id)) })
                        }
                    }
                    composable(Routes.INVENTORY_ORDERS) {
                        ListWithBack("Inventory orders", onBack = { navController.popBackStack() }) {
                            InventoryOrdersScreen(onOpenOrder = { id -> navController.navigate(Routes.inventoryOrder(id)) })
                        }
                    }
                    composable(Routes.PRODUCTS) {
                        ProductsScreen(
                            onBack = { navController.popBackStack() },
                            onAddProduct = { navController.navigate(Routes.ADD_PRODUCT) },
                            onCreateStore = { navController.navigate(Routes.CREATE_STORE) },
                            onAddAdvanced = { navController.navigate(Routes.ADD_PRODUCT_ADVANCED) },
                            onOpenProduct = { id -> navController.navigate(Routes.product(id)) },
                        )
                    }
                    composable(Routes.ADD_PRODUCT_ADVANCED) {
                        AdvancedProductCreateScreen(
                            onBack = { navController.popBackStack() },
                            onCreated = {
                                navController.navigate(Routes.PRODUCTS) {
                                    popUpTo(Routes.MAIN)
                                }
                            },
                        )
                    }
                    composable(Routes.PRODUCT) { entry ->
                        val productId = entry.arguments?.getString("productId").orEmpty()
                        ProductEditScreen(
                            productId = productId,
                            onBack = { navController.popBackStack() },
                            onOpenVariant = { variantId -> navController.navigate(Routes.productVariant(productId, variantId)) },
                        )
                    }
                    composable(Routes.PRODUCT_VARIANT) { entry ->
                        VariantEditScreen(
                            productId = entry.arguments?.getString("productId").orEmpty(),
                            variantId = entry.arguments?.getString("variantId").orEmpty(),
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.ADD_PRODUCT) {
                        AddProductScreen(
                            onBack = { navController.popBackStack() },
                            // Land on the list, the new product at the top of it.
                            onCreated = {
                                navController.navigate(Routes.PRODUCTS) {
                                    popUpTo(Routes.MAIN)
                                }
                            },
                        )
                    }
                    composable(Routes.CREATE_STORE) {
                        CreateStoreStep(initialName = "", onDone = { navController.popBackStack() })
                    }
                    composable(Routes.ASSISTANT) {
                        ListWithBack("Assistant", onBack = { navController.popBackStack() }) {
                            AssistantScreen()
                        }
                    }
                    composable(Routes.PLAN) {
                        PlanBillingScreen(onBack = { navController.popBackStack() })
                    }
                    composable(Routes.ASKS) {
                        AsksScreen(
                            onBack = { navController.popBackStack() },
                            onOpen = { t -> openTarget(navController, uriHandler, t) },
                        )
                    }
                    composable(Routes.NOTIFICATIONS) {
                        NotificationsScreen(
                            onBack = { navController.popBackStack() },
                            onOpen = { t -> openTarget(navController, uriHandler, t) },
                        )
                    }
                    composable(Routes.TWO_STEP) {
                        TwoStepSetupScreen(auth = auth, onBack = { navController.popBackStack() })
                    }
                    composable(Routes.INCOMING) {
                        IncomingDeliveriesScreen(
                            onBack = { navController.popBackStack() },
                            onOpenDelivery = { id ->
                                navController.navigate(Routes.incomingOrder(id))
                            },
                        )
                    }
                    composable(
                        Routes.PAYMENTS,
                        arguments = listOf(navArgument("runId") { nullable = true; defaultValue = null }),
                    ) { entry ->
                        PaymentsScreen(
                            auth = auth,
                            forRunId = entry.arguments?.getString("runId"),
                            onOpenSubmission = { id -> navController.navigate(Routes.payment(id)) },
                            onRequestPayment = { runId -> navController.navigate(Routes.requestPayment(runId)) },
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.PAYMENT) { entry ->
                        PaymentSubmissionScreen(
                            submissionId = entry.arguments?.getString("submissionId").orEmpty(),
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(
                        Routes.REQUEST_PAYMENT,
                        arguments = listOf(navArgument("runId") { nullable = true; defaultValue = null }),
                    ) { entry ->
                        RequestPaymentScreen(
                            preselectRunId = entry.arguments?.getString("runId"),
                            onDone = { navController.popBackStack() },
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.INCOMING_ORDER) { entry ->
                        val orderId = entry.arguments?.getString("orderId").orEmpty()
                        IncomingDeliveryDetailScreen(
                            deliveryId = orderId,
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.TASK) { entry ->
                        val taskId = entry.arguments?.getString("taskId").orEmpty()
                        TaskDetailScreen(
                            taskId = taskId,
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.ALBUM_REVIEW) { entry ->
                        AlbumReviewScreen(
                            linkId = entry.arguments?.getString("linkId").orEmpty(),
                            onBack = { navController.popBackStack() },
                        )
                    }
                    composable(Routes.FOLDER) { entry ->
                        val folderId = entry.arguments?.getString("folderId").orEmpty()
                        SharedFolderDetailScreen(
                            folderId = folderId,
                            onBack = { navController.popBackStack() },
                        )
                    }
                }
            }
        }
    }
}

/** The brand gate shown while (or after) the session restores — the same
 *  black-and-white mark the system splash uses. With [onRetry] non-null it
 *  doubles as the "couldn't reach the server" state: the stored token is
 *  kept and Retry re-runs the restore instead of forcing a sign-in. */
@Composable
private fun RestoringGate(onRetry: (() -> Unit)?) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(LunaSky),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = androidx.compose.ui.graphics.Color.Transparent,
            modifier = Modifier.size(120.dp),
        ) {
            Image(
                painter = painterResource(R.drawable.ic_launcher_foreground),
                contentDescription = null,
                modifier = Modifier.padding(4.dp),
            )
        }
        Spacer(Modifier.height(12.dp))
            Text(
                text = "Luna",
                fontSize = 30.sp,
                fontWeight = FontWeight.Bold,
                color = LunaSilver,
            )
        Spacer(Modifier.height(28.dp))
        if (onRetry == null) {
            CircularProgressIndicator(color = LunaSilver)
        } else {
            Text(
                text = "Couldn't reach the server. Your sign-in is kept — check your connection.",
                fontSize = 13.sp,
                color = LunaMuted,
                modifier = Modifier.padding(horizontal = 40.dp),
            )
            Spacer(Modifier.height(18.dp))
            Button(
                onClick = onRetry,
                shape = com.jyt.partner.ui.theme.JytShape.control,
                colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                    containerColor = LunaSilver,
                    contentColor = LunaSky,
                ),
            ) { Text("Retry") }
        }
    }
}

// The Luna gate in black and white, matching the app theme and the splash.
private val LunaSky = androidx.compose.ui.graphics.Color(0xFF000000)
private val LunaSilver = androidx.compose.ui.graphics.Color(0xFFFFFFFF)
private val LunaMuted = androidx.compose.ui.graphics.Color(0xFF9E9E9E)

private enum class Tab(val label: String, val filled: androidx.compose.ui.graphics.vector.ImageVector, val outlined: androidx.compose.ui.graphics.vector.ImageVector) {
    HOME("Home", Icons.Filled.Home, Icons.Outlined.Home),
    ORDERS("Orders", Icons.Filled.ReceiptLong, Icons.Outlined.ReceiptLong),
    TASKS("Tasks", Icons.Filled.Timeline, Icons.Outlined.Timeline),
    FOLDERS("Folders", Icons.Filled.FolderOpen, Icons.Outlined.FolderOpen),
    ASSISTANT("Assistant", Icons.Filled.AutoAwesome, Icons.Outlined.AutoAwesome),
    SETTINGS("Settings", Icons.Filled.Settings, Icons.Outlined.Settings),
}

/**
 * #3041 — open what an ask, a bell row or a push points at. The app's own
 * screen when it has one, else that page of partner web in the browser.
 */
internal fun openTarget(
    navController: androidx.navigation.NavHostController,
    uriHandler: androidx.compose.ui.platform.UriHandler,
    target: com.jyt.partner.models.AppTarget,
) {
    when (target) {
        is com.jyt.partner.models.AppTarget.Run -> navController.navigate(Routes.run(target.id))
        is com.jyt.partner.models.AppTarget.Task -> navController.navigate(Routes.task(target.id))
        is com.jyt.partner.models.AppTarget.Enquiry -> navController.navigate(Routes.enquiry(target.id))
        is com.jyt.partner.models.AppTarget.IncomingDelivery -> navController.navigate(Routes.incomingOrder(target.id))
        is com.jyt.partner.models.AppTarget.InventoryOrder -> navController.navigate(Routes.inventoryOrder(target.id))
        is com.jyt.partner.models.AppTarget.Web ->
            runCatching { uriHandler.openUri(com.jyt.partner.models.AskRouting.webUrl(target.path)) }
    }
}

/** A list screen pushed from Home, with a back arrow (it used to be a tab). */
@Composable
private fun ListWithBack(title: String, onBack: () -> Unit, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize().navigationBarsPadding()) {
        JytTopBar(
            title = { Text(title) },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            },
        )
        content()
    }
}

/** One thing the (+) sheet offers. */
private data class QuickAction(
    val title: String,
    val subtitle: String,
    val icon: androidx.compose.ui.graphics.vector.ImageVector,
    val onClick: () -> Unit,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MainScaffold(auth: AuthViewModel, navController: androidx.navigation.NavHostController) {
    val context = LocalContext.current
    val uriHandler = androidx.compose.ui.platform.LocalUriHandler.current
    val state by auth.state.collectAsState()
    val me = (state as? AuthViewModel.State.SignedIn)?.me
    val individual = me?.workspaceType == "individual"

    // #2717 — partner web's home in a phone's shape: Home first, the rest of
    // the old tabs reached from it, and a (+) in the middle of the bar for the
    // things a partner starts. An "individual" (model, freelancer…) keeps
    // their tasks and folders; the persona field is the one partner-ui's
    // buildCoreRoutes routes on.
    val leftTabs = if (individual) listOf(Tab.HOME, Tab.TASKS) else listOf(Tab.HOME, Tab.ORDERS)
    val rightTabs = if (individual) listOf(Tab.FOLDERS, Tab.SETTINGS) else listOf(Tab.ASSISTANT, Tab.SETTINGS)
    val tabs = leftTabs + rightTabs

    var selectedTab by rememberSaveable { mutableStateOf(Tab.HOME) }
    if (selectedTab !in tabs) selectedTab = Tab.HOME
    var showActions by remember { mutableStateOf(false) }
    // The Orders tab: every order (kind filter) or the designs.
    var ordersSegment by rememberSaveable { mutableStateOf(OrdersSegment.ORDERS) }
    var ordersKind by rememberSaveable { mutableStateOf<OrderKind?>(null) }
    fun openOrders(kind: OrderKind?) {
        ordersSegment = OrdersSegment.ORDERS
        ordersKind = kind
        selectedTab = Tab.ORDERS
    }

    // Whether "Add a product" or "Set up your store" leads the (+) sheet.
    // Reloaded each time the sheet opens, so a store made a minute ago counts.
    var hasStore by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(showActions) {
        if (showActions && !individual) {
            hasStore = runCatching { PartnerApi.get(context).partnerStores().isNotEmpty() }.getOrNull()
        }
    }

    val actions: List<QuickAction> = if (individual) {
        listOf(
            QuickAction("Ask the assistant", "Questions about your tasks and folders", Icons.Filled.AutoAwesome) {
                navController.navigate(Routes.ASSISTANT)
            },
            QuickAction("Open your folders", "Upload photos and files", Icons.Filled.FolderOpen) {
                selectedTab = Tab.FOLDERS
            },
        )
    } else {
        listOfNotNull(
            if (hasStore == false) {
                QuickAction("Set up your store", "Needed before you can add products", Icons.Filled.Storefront) {
                    navController.navigate(Routes.CREATE_STORE)
                }
            } else {
                QuickAction("Add a product", "Name, price and photos. Goes live in your store", Icons.Filled.AddBox) {
                    navController.navigate(Routes.ADD_PRODUCT)
                }
            },
            QuickAction("Your products", "See everything in your store", Icons.Filled.Inventory2) {
                navController.navigate(Routes.PRODUCTS)
            },
            QuickAction("Your orders", "Retail, design work and inventory, in one list", Icons.Filled.ReceiptLong) {
                openOrders(null)
            },
            QuickAction("Ask the assistant", "Orders, designs, payments", Icons.Filled.AutoAwesome) {
                selectedTab = Tab.ASSISTANT
            },
        )
    }

    Scaffold(
        bottomBar = {
            // Partner web's sidebar in a phone's shape: white bar, a top
            // hairline, the selected tab in fg-base on a neutral tag fill.
            Column {
                JytDivider()
                NavigationBar(
                    containerColor = JytTheme.colors.bgBase,
                    tonalElevation = 0.dp,
                ) {
                    @Composable
                    fun TabItem(tab: Tab) {
                        NavigationBarItem(
                            selected = tab == selectedTab,
                            onClick = { selectedTab = tab },
                            icon = {
                                Icon(
                                    imageVector = if (tab == selectedTab) tab.filled else tab.outlined,
                                    contentDescription = tab.label,
                                )
                            },
                            label = { Text(tab.label, style = JytText.compactXsmallPlus) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = JytTheme.colors.fgBase,
                                selectedTextColor = JytTheme.colors.fgBase,
                                indicatorColor = JytTheme.colors.tagNeutral.bg,
                                unselectedIconColor = JytTheme.colors.fgMuted,
                                unselectedTextColor = JytTheme.colors.fgMuted,
                            ),
                        )
                    }
                    leftTabs.forEach { TabItem(it) }
                    // The (+): a filled round button, not a tab — it opens a sheet.
                    Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                        Surface(
                            onClick = { showActions = true },
                            shape = CircleShape,
                            color = JytTheme.colors.fgBase,
                            modifier = Modifier.size(48.dp).semantics { contentDescription = "New: add something" },
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Filled.Add, contentDescription = null, tint = JytTheme.colors.bgBase)
                            }
                        }
                    }
                    rightTabs.forEach { TabItem(it) }
                }
            }
        },
    ) { padding ->
        // consumeWindowInsets: the bottom bar's height is already padded here,
        // so a screen's imePadding (the assistant composer) only adds the rest.
        Column(
            modifier = Modifier.padding(padding).consumeWindowInsets(padding),
        ) {
            if (selectedTab == Tab.ORDERS) JytPageHeading("Orders")
            when (selectedTab) {
                Tab.HOME -> HomeScreen(
                    workspaceType = me?.workspaceType,
                    refreshKey = 0,
                    onOpenDesignOrders = { openOrders(OrderKind.DESIGN) },
                    // #2948 — designs are rows of Orders (Type: Design), not a segment.
                    onOpenDesigns = { openOrders(OrderKind.DESIGN) },
                    onOpenInventory = { navController.navigate(Routes.INVENTORY_ORDERS) },
                    onOpenProducts = { navController.navigate(Routes.PRODUCTS) },
                    onOpenTasks = { selectedTab = Tab.TASKS },
                    onOpenFolders = { selectedTab = Tab.FOLDERS },
                    onOpenAlbumReview = { id -> navController.navigate("album-review/$id") },
                    onCreateStore = { navController.navigate(Routes.CREATE_STORE) },
                    onAddProduct = { navController.navigate(Routes.ADD_PRODUCT) },
                    onOpenTarget = { t -> openTarget(navController, uriHandler, t) },
                    onSeeAllAsks = { navController.navigate(Routes.ASKS) },
                    onOpenNotifications = { navController.navigate(Routes.NOTIFICATIONS) },
                    onAsk = { q ->
                        if (q.isNotBlank()) com.jyt.partner.assistant.AssistantHandoff.pending = q
                        // Individuals have no Assistant tab; it is a pushed screen for them.
                        if (Tab.ASSISTANT in tabs) selectedTab = Tab.ASSISTANT else navController.navigate(Routes.ASSISTANT)
                    },
                )
                Tab.TASKS -> TasksScreen(
                    onOpenTask = { id -> navController.navigate(Routes.task(id)) },
                )
                Tab.FOLDERS -> SharedFoldersScreen(
                    onOpenFolder = { id -> navController.navigate(Routes.folder(id)) },
                )
                Tab.ORDERS -> OrdersHub(
                    segment = ordersSegment,
                    onSegment = { ordersSegment = it },
                    kind = ordersKind,
                    onKind = { ordersKind = it },
                    onOpenSale = { id -> navController.navigate(Routes.sale(id)) },
                    onOpenDesignOrder = { id -> navController.navigate(Routes.order(id)) },
                    onOpenInventoryOrder = { id -> navController.navigate(Routes.inventoryOrder(id)) },
                    onOpenDesign = { id -> navController.navigate(Routes.design(id)) },
                    onOpenEnquiry = { id -> navController.navigate(Routes.enquiry(id)) },
                    onOpenQuote = { id -> navController.navigate(Routes.quote(id)) },
                    onOpenIncoming = { id -> navController.navigate(Routes.incomingOrder(id)) },
                )
                Tab.ASSISTANT -> AssistantScreen()
                Tab.SETTINGS -> SettingsScreen(
                    auth = auth,
                    onOpenIncoming = { navController.navigate(Routes.INCOMING) },
                    onOpenPayments = { navController.navigate(Routes.payments()) },
                    onOpenPlan = { navController.navigate(Routes.PLAN) },
                    onOpenTwoStep = { navController.navigate(Routes.TWO_STEP) },
                )
            }
        }
    }

    if (showActions) {
        ModalBottomSheet(
            onDismissRequest = { showActions = false },
            containerColor = JytTheme.colors.bgBase,
        ) {
            Column(Modifier.navigationBarsPadding().padding(bottom = 12.dp)) {
                Text(
                    "What do you want to do?",
                    style = JytText.h2,
                    color = JytTheme.colors.fgBase,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
                actions.forEach { action ->
                    JytListRow(
                        title = action.title,
                        subtitle = action.subtitle,
                        leading = { Icon(action.icon, contentDescription = null, tint = JytTheme.colors.fgSubtle) },
                        onClick = {
                            showActions = false
                            action.onClick()
                        },
                    )
                }
            }
        }
    }
}
