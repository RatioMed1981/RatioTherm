package com.ratiotherm

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.navigation.compose.*
import com.ratiotherm.ui.screens.*
import com.ratiotherm.ui.theme.RatioThermTheme
import com.ratiotherm.viewmodel.MainViewModel

sealed class Schermata(val route: String, val label: String, val icon: ImageVector) {
    object Home          : Schermata("home",          "Stato",   Icons.Default.Home)
    object Controllo     : Schermata("controllo",     "Controllo", Icons.Default.Thermostat)
    object Programmazione: Schermata("programmazione","Programma", Icons.Default.Schedule)
    object Grafici       : Schermata("grafici",       "Grafici",  Icons.Default.ShowChart)
    object Impostazioni  : Schermata("impostazioni",  "Config.",  Icons.Default.Settings)
}

val SCHERMATE = listOf(
    Schermata.Home,
    Schermata.Controllo,
    Schermata.Programmazione,
    Schermata.Grafici,
    Schermata.Impostazioni
)

class MainActivity : ComponentActivity() {

    private val vm: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            RatioThermTheme {
                RatioThermApp(vm)
            }
        }
    }
}

@Composable
fun RatioThermApp(vm: MainViewModel) {
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val routeAttuale = backStack?.destination?.route

    Scaffold(
        bottomBar = {
            NavigationBar {
                SCHERMATE.forEach { schermata ->
                    NavigationBarItem(
                        selected      = routeAttuale == schermata.route,
                        onClick       = {
                            navController.navigate(schermata.route) {
                                popUpTo(navController.graph.startDestinationId) { saveState = true }
                                launchSingleTop = true
                                restoreState    = true
                            }
                        },
                        icon  = { Icon(schermata.icon, schermata.label) },
                        label = { Text(schermata.label) }
                    )
                }
            }
        }
    ) { innerPadding ->
        NavHost(
            navController    = navController,
            startDestination = Schermata.Home.route,
            modifier         = Modifier.padding(innerPadding)
        ) {
            composable(Schermata.Home.route)           { HomeScreen(vm) }
            composable(Schermata.Controllo.route)      { ControlloScreen(vm) }
            composable(Schermata.Programmazione.route) { ProgrammazioneScreen(vm) }
            composable(Schermata.Grafici.route)        { GraficiScreen(vm) }
            composable(Schermata.Impostazioni.route)   { ImpostazioniScreen(vm) }
        }
    }
}
